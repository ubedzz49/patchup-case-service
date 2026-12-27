import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { HttpError, requireAdmin, requireInternal } from "./http/auth.js";
import { internalCall } from "./http/internal-client.js";
import { inTx } from "./db/pool.js";
import { deadlineAction } from "./domain/panel.js";
import { autoForfeitDue, canExtend, classifyStall, CONTACT_WINDOW_DAYS, EXTENSION_DAYS } from "./domain/stall.js";

export interface StallDeps {
  db: pg.Pool;
  svc: { identity: string; payment: string; notify: string };
  publicUrl: string;
  users: (ids: string[]) => Promise<Map<string, { id: string; name: string | null; phone: string }>>;
  sms: (req: FastifyRequest, phone: string, template: string, body: string) => Promise<unknown>;
  notify: (req: FastifyRequest, userIds: string[], kind: string, title: string, body: string, link: string) => Promise<unknown>;
  systemMessage: (caseId: string, body: string) => Promise<unknown>;
}

const uuid = { type: "string", format: "uuid" };
const idParams = { type: "object", properties: { id: uuid } };

export function registerStall(app: FastifyInstance, d: StallDeps) {
  const { db } = d;
  const ownerPhone = async (ownerId: string) => (await d.users([ownerId])).get(ownerId)?.phone;

  // closes a case whose time ran out. With refund, any paid sitting not yet held goes back to the
  // family; without (the family went silent), Patch Up keeps it. Experts were already paid for
  // the minutes they actually sat, so nothing changes for them
  async function closeExpired(req: FastifyRequest, cs: Record<string, any>, o: { refund: boolean; note: string; unresponsive: string[]; silent?: boolean }) {
    const closed = await inTx(db, async (tx) => {
      const r = await tx.query(
        `UPDATE cases SET status = 'closed', outcome = 'expired', closing_note = $2, closed_at = now(), forfeited = $3, unresponsive_experts = $4
         WHERE id = $1 AND status IN ('active','stalled') RETURNING id`,
        [cs.id, o.note, !o.refund, o.unresponsive],
      );
      if (!r.rows[0]) return false;
      await tx.query("UPDATE sittings SET status = 'cancelled' WHERE case_id = $1 AND status IN ('planned','proposing','scheduled','paid')", [cs.id]);
      // an expert who never answered the family's proposed times gets a no-show on their record
      if (o.unresponsive.length) await tx.query("UPDATE case_experts SET no_shows = no_shows + 1 WHERE case_id = $1 AND expert_id = ANY($2) AND status = 'accepted'", [cs.id, o.unresponsive]);
      return true;
    });
    if (!closed) return false;
    const experts = await db.query("SELECT expert_id, no_shows FROM case_experts WHERE case_id = $1 AND status = 'accepted'", [cs.id]);
    await internalCall(d.svc.payment, "/internal/cases/close", { body: o.refund ? { caseId: cs.id } : { caseId: cs.id, forfeit: "platform" } });
    await internalCall(d.svc.identity, "/internal/experts/case-closed", { body: { caseId: cs.id, outcome: "expired", experts: experts.rows.map((e) => ({ id: e.expert_id, noShows: e.no_shows })) } });
    const why = o.silent ? "We couldn't reach you for a week, so as" : "Our team has closed it, and as";
    await d.systemMessage(cs.id, o.refund ? "The 30 days are over, so this case is now closed. Anything paid for sittings that didn't happen has been refunded." : `This case is now closed. ${why} the terms say, sittings that were paid but not held aren't refunded.`);
    const phone = await ownerPhone(cs.owner_id);
    if (phone) await d.sms(req, phone, "case_expired", o.refund ? `Patch Up: "${cs.display_name}" has reached the end of its 30 days and is now closed. Anything unused has been refunded.` : `Patch Up: "${cs.display_name}" is now closed. ${why} the terms say, paid sittings that weren't held aren't refunded.`);
    await d.notify(req, [cs.owner_id, ...experts.rows.map((e) => e.expert_id)], "case_closed", "Case closed: time ran out", cs.display_name, `/app/cases/${cs.id}`);
    return true;
  }

  // the family is holding things up: pause the case and hand it to our team
  async function stall(req: FastifyRequest, cs: Record<string, any>, unresponsive: string[]) {
    const r = await db.query("UPDATE cases SET status = 'stalled', stalled_at = now(), unresponsive_experts = $2 WHERE id = $1 AND status = 'active' RETURNING id", [cs.id, unresponsive]);
    if (!r.rows[0]) return;
    await d.systemMessage(cs.id, `The 30 days are over and some sittings never happened, so this case is paused. Our team will call you to decide the next step together. If we can't reach you within ${CONTACT_WINDOW_DAYS} days, the case closes without a refund for paid sittings that weren't held.`);
    const phone = await ownerPhone(cs.owner_id);
    if (phone) await d.sms(req, phone, "case_stalled", `Patch Up: the 30 days for "${cs.display_name}" are over and some sittings are still pending. Our team will call you soon. Please pick up so we can decide the next step together.`);
    await d.notify(req, [cs.owner_id], "case_stalled", "Your case is paused", "Our team will call you to decide the next step.", `/app/cases/${cs.id}`);
  }

  // runs every few minutes: 7- and 2-day reminders, then the day-30 rule, then the 7-day follow-up rule
  async function run(req: FastifyRequest) {
    const now = new Date();
    const out = { alerts: 0, closed: 0, stalled: 0, forfeited: 0 };
    const active = await db.query("SELECT * FROM cases WHERE status = 'active' AND deadline_at < now() + interval '8 days' LIMIT 200");
    for (const cs of active.rows) {
      const act = deadlineAction(new Date(cs.deadline_at), now, cs.alerts_sent);
      if (!act) continue;
      if (act.kind === "alert") {
        await db.query("UPDATE cases SET alerts_sent = array_append(alerts_sent, $2) WHERE id = $1", [cs.id, `d${act.days}`]);
        const phone = await ownerPhone(cs.owner_id);
        const msg = `${act.days} days left for "${cs.display_name}". Propose times for the sittings still pending so nothing is missed.`;
        if (phone) await d.sms(req, phone, "deadline_alert", `Patch Up: ${msg}`);
        await d.notify(req, [cs.owner_id], "deadline_alert", `${act.days} days left`, msg, `/app/cases/${cs.id}`);
        out.alerts++;
        continue;
      }
      const s = await db.query(
        `SELECT s.status, s.expert_ids, s.scheduled_at, s.minutes,
                COALESCE((SELECT array_agg(DISTINCT p.expert_id) FROM slot_options o JOIN slot_picks p ON p.option_id = o.id WHERE o.sitting_id = s.id), '{}') AS picked_by
         FROM sittings s WHERE s.case_id = $1`,
        [cs.id],
      );
      // a paid sitting may still be settling (it pays the panel for the minutes held); wait for it
      if (s.rows.some((x) => x.status === "paid")) continue;
      const verdict = classifyStall(s.rows.map((x) => ({ status: x.status, expertIds: x.expert_ids, pickedBy: x.picked_by })));
      if (verdict.waitingOn === "family") {
        await stall(req, cs, verdict.unresponsiveExperts);
        out.stalled++;
      } else if (await closeExpired(req, cs, { refund: true, note: verdict.waitingOn === "experts" ? "Time ran out while waiting on the panel" : "Time ran out", unresponsive: verdict.unresponsiveExperts })) {
        out.closed++;
      }
    }
    const stalled = await db.query("SELECT * FROM cases WHERE status = 'stalled' LIMIT 200");
    for (const cs of stalled.rows) {
      const contacts = await db.query("SELECT reached FROM stall_contacts WHERE case_id = $1", [cs.id]);
      if (!autoForfeitDue(new Date(cs.stalled_at), contacts.rows, now)) continue;
      if (await closeExpired(req, cs, { refund: false, note: `No reply to our calls for ${CONTACT_WINDOW_DAYS} days`, unresponsive: cs.unresponsive_experts, silent: true })) out.forfeited++;
    }
    return out;
  }

  app.post("/internal/deadlines/run", async (req) => {
    requireInternal(req);
    return run(req);
  });
  // test hook: move a case's clocks (internal only)
  app.post<{ Params: { id: string }; Body: { deadlineAt?: string; stalledAt?: string } }>("/internal/cases/:id/clock", async (req) => {
    requireInternal(req);
    if (req.body.deadlineAt) await db.query("UPDATE cases SET deadline_at = $2 WHERE id = $1", [req.params.id, new Date(req.body.deadlineAt)]);
    if (req.body.stalledAt) await db.query("UPDATE cases SET stalled_at = $2 WHERE id = $1", [req.params.id, new Date(req.body.stalledAt)]);
    return { ok: true };
  });

  // ---- our team's follow-up queue
  app.get("/admin/cases/stalled", async (req) => {
    requireAdmin(req);
    const { rows } = await db.query(
      `SELECT c.id, c.code, c.display_name, c.owner_id, c.stalled_at, c.extended_at, c.deadline_at, c.unresponsive_experts,
              (SELECT count(*)::int FROM sittings s WHERE s.case_id = c.id AND s.status = 'completed') AS done,
              (SELECT count(*)::int FROM sittings s WHERE s.case_id = c.id) AS total,
              COALESCE((SELECT json_agg(json_build_object('id', k.id, 'reached', k.reached, 'note', k.note, 'createdAt', k.created_at) ORDER BY k.created_at)
                        FROM stall_contacts k WHERE k.case_id = c.id), '[]') AS contacts
       FROM cases c WHERE c.status = 'stalled' ORDER BY c.stalled_at ASC`,
    );
    const ids = [...new Set(rows.flatMap((r) => [r.owner_id, ...r.unresponsive_experts]))];
    const people = await d.users(ids);
    return {
      cases: rows.map((r) => {
        const reached = r.contacts.some((k: { reached: boolean }) => k.reached);
        return {
          id: r.id,
          code: r.code,
          displayName: r.display_name,
          owner: { name: people.get(r.owner_id)?.name ?? "Family", phone: people.get(r.owner_id)?.phone },
          stalledAt: r.stalled_at,
          canExtend: canExtend(r.extended_at),
          sittingsDone: r.done,
          sittingsTotal: r.total,
          unresponsiveExperts: r.unresponsive_experts.map((id: string) => people.get(id)?.name ?? "Expert"),
          contacts: r.contacts,
          reached,
          // closes with no refund at this time unless someone reaches the family first
          autoCloseAt: reached ? null : new Date(new Date(r.stalled_at).getTime() + CONTACT_WINDOW_DAYS * 86_400_000).toISOString(),
        };
      }),
    };
  });

  const stalledCase = async (id: string) => {
    const { rows } = await db.query("SELECT * FROM cases WHERE id = $1", [id]);
    if (!rows[0]) throw new HttpError(404, "not_found");
    if (rows[0].status !== "stalled") throw new HttpError(409, "not_stalled", "This case isn't waiting on a follow-up");
    return rows[0];
  };

  app.post<{ Params: { id: string }; Body: { reached: boolean; note?: string } }>(
    "/admin/cases/:id/contacts",
    { schema: { params: idParams, body: { type: "object", required: ["reached"], properties: { reached: { type: "boolean" }, note: { type: "string", maxLength: 1000 } } } } },
    async (req) => {
      const a = requireAdmin(req);
      const cs = await stalledCase(req.params.id);
      await db.query("INSERT INTO stall_contacts (case_id, admin_id, reached, note) VALUES ($1,$2,$3,$4)", [cs.id, a.id, req.body.reached, req.body.note?.trim() ?? ""]);
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string } }>("/admin/cases/:id/extend", { schema: { params: idParams } }, async (req) => {
    requireAdmin(req);
    const cs = await stalledCase(req.params.id);
    if (!canExtend(cs.extended_at)) throw new HttpError(409, "already_extended", "A case can be extended only once");
    await db.query(
      `UPDATE cases SET status = 'active', stalled_at = NULL, extended_at = now(), alerts_sent = '{}', deadline_at = now() + interval '${EXTENSION_DAYS} days' WHERE id = $1`,
      [cs.id],
    );
    await d.systemMessage(cs.id, `Good news: our team has given this case ${EXTENSION_DAYS} more days. Propose times for the sittings still pending.`);
    const phone = await ownerPhone(cs.owner_id);
    if (phone) await d.sms(req, phone, "case_extended", `Patch Up: "${cs.display_name}" has ${EXTENSION_DAYS} more days. Propose times for the sittings still pending.`);
    await d.notify(req, [cs.owner_id], "case_extended", `${EXTENSION_DAYS} more days`, cs.display_name, `/app/cases/${cs.id}`);
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { refund: boolean; note?: string } }>(
    "/admin/cases/:id/stall-close",
    { schema: { params: idParams, body: { type: "object", required: ["refund"], properties: { refund: { type: "boolean" }, note: { type: "string", maxLength: 1000 } } } } },
    async (req) => {
      requireAdmin(req);
      const cs = await stalledCase(req.params.id);
      const note = req.body.note?.trim() || (req.body.refund ? "Closed by our team after follow-up" : "Closed by our team without refund");
      await closeExpired(req, cs, { refund: req.body.refund, note, unresponsive: cs.unresponsive_experts });
      return { ok: true };
    },
  );
}
