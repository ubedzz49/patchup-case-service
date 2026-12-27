// v3 panel tools: private panel notes, the shared board (agreed points and homework), the
// understanding note the family acknowledges, anonymous testimonials, the trusted mediator,
// rescheduling and sitting reminders. Registered from buildApp with the helpers it already has.
import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { HttpError, requireAdmin, requireCaller, requireInternal, type Caller } from "./http/auth.js";
import { inTx } from "./db/pool.js";
import { validateOptions } from "./domain/scheduling.js";
import { msg, timeOf, when } from "./domain/messages.js";
import { canPublishUnderstanding, canReschedule, canWriteNote, MEDIATOR_SITTING_KINDS, mediatorProblem, reminderDue, RESCHEDULE_MIN_HOURS } from "./domain/panel.js";

type Access = { kind: "owner" | "expert" | "admin"; expertStatus?: string };
export interface PanelDeps {
  db: pg.Pool;
  publicUrl: string;
  linkSecret: string;
  access: (caseId: string, c: Caller) => Promise<{ row: Record<string, any>; access: Access }>;
  partyContext: (token: string) => Promise<{ party: Record<string, any>; row: Record<string, any> }>;
  partyToken: (partyId: string) => string;
  joinTicket: (caseRow: Record<string, any>, s: Record<string, any>, identity: string, name: string, kind: string) => Promise<unknown>;
  users: (ids: string[]) => Promise<Map<string, { id: string; name: string | null; phone: string }>>;
  sms: (req: FastifyRequest, phone: string, template: string, body: string) => Promise<unknown>;
  notify: (req: FastifyRequest, userIds: string[], kind: string, title: string, body: string, link: string) => Promise<unknown>;
  systemMessage: (caseId: string, body: string) => Promise<unknown>;
}

const uuid = { type: "string", format: "uuid" };
const idParams = { type: "object", properties: { id: uuid } };
const sidParams = { type: "object", properties: { id: uuid, sid: uuid } };
const itemParams = { type: "object", properties: { id: uuid, itemId: uuid } };
const ist = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(d);
const istTime = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" }).format(d);
const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

// the mediator's link is bound to the case and their phone, so changing the mediator retires it
const mediatorKey = (secret: string) => crypto.createHash("sha256").update("mediator-link:" + secret).digest();
export function mediatorToken(caseId: string, phone: string, secret: string): string {
  return `${caseId}.${crypto.createHmac("sha256", mediatorKey(secret)).update(`${caseId}|${phone}`).digest("base64url").slice(0, 32)}`;
}

export function registerPanelTools(app: FastifyInstance, d: PanelDeps) {
  const { db } = d;
  const mediatorLink = (caseId: string, phone: string) => `${d.publicUrl}/m/${mediatorToken(caseId, phone, d.linkSecret)}`;
  const partyLink = (p: Record<string, any>, caseId: string) => (p.is_owner ? `${d.publicUrl}/app/cases/${caseId}` : `${d.publicUrl}/p/${d.partyToken(p.id)}`);
  const onPanel = (a: Access) => a.kind === "admin" || (a.kind === "expert" && a.expertStatus === "accepted");
  const expertName = async (caseId: string, expertId: string) =>
    (await db.query("SELECT name FROM case_experts WHERE case_id = $1 AND expert_id = $2", [caseId, expertId])).rows[0]?.name ?? "Your panel";

  // ---------------------------------------------------------------- panel notes (experts only)
  app.get<{ Params: { id: string } }>("/cases/:id/notes", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req);
    const { row, access } = await d.access(req.params.id, c);
    if (!onPanel(access)) throw new HttpError(404, "not_found");
    const { rows } = await db.query(
      `SELECT n.sitting_id, n.expert_id, n.body, n.updated_at, e.name, e.kind FROM panel_notes n
       LEFT JOIN case_experts e ON e.case_id = n.case_id AND e.expert_id = n.expert_id WHERE n.case_id = $1 ORDER BY n.updated_at`,
      [row.id],
    );
    return { notes: rows.map((r) => ({ sittingId: r.sitting_id, expertId: r.expert_id, expertName: r.name, expertKind: r.kind, body: r.body, updatedAt: r.updated_at })) };
  });

  app.put<{ Params: { id: string; sid: string }; Body: { body: string } }>(
    "/cases/:id/sittings/:sid/notes",
    { schema: { params: sidParams, body: { type: "object", required: ["body"], additionalProperties: false, properties: { body: { type: "string", maxLength: 4000 } } } } },
    async (req) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "expert" || access.expertStatus !== "accepted") throw new HttpError(404, "not_found");
      const s = (await db.query("SELECT * FROM sittings WHERE id = $1 AND case_id = $2", [req.params.sid, row.id])).rows[0];
      if (!s) throw new HttpError(404, "sitting_not_found");
      if (!s.expert_ids.includes(c.id)) throw new HttpError(403, "not_in_sitting");
      if (!canWriteNote(s.status)) throw new HttpError(409, "not_yet", "You can write notes once the sitting is over");
      const body = req.body.body.trim();
      if (!body) {
        await db.query("DELETE FROM panel_notes WHERE sitting_id = $1 AND expert_id = $2", [s.id, c.id]);
        return { ok: true, deleted: true };
      }
      await db.query(
        `INSERT INTO panel_notes (sitting_id, expert_id, case_id, body) VALUES ($1,$2,$3,$4)
         ON CONFLICT (sitting_id, expert_id) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`,
        [s.id, c.id, row.id, body],
      );
      return { ok: true };
    },
  );

  // ---------------------------------------------------------------- the board
  async function boardOf(caseId: string) {
    const { rows } = await db.query(
      `SELECT b.*, p.name AS party_name FROM board_items b LEFT JOIN case_parties p ON p.id = b.party_id WHERE b.case_id = $1 ORDER BY b.created_at`,
      [caseId],
    );
    return rows.map((r) => ({ id: r.id, kind: r.kind, body: r.body, partyId: r.party_id, partyName: r.party_name, createdByName: r.created_by_name, doneAt: r.done_at, createdAt: r.created_at }));
  }

  app.get<{ Params: { id: string } }>("/cases/:id/board", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req);
    const { row, access } = await d.access(req.params.id, c);
    if (access.kind === "expert" && access.expertStatus !== "accepted") throw new HttpError(403, "accept_first");
    return { items: await boardOf(row.id) };
  });

  app.post<{ Params: { id: string }; Body: { kind: "agreed" | "homework"; body: string; partyId?: string | null } }>(
    "/cases/:id/board",
    {
      schema: {
        params: idParams,
        body: { type: "object", required: ["kind", "body"], additionalProperties: false, properties: { kind: { type: "string", enum: ["agreed", "homework"] }, body: { type: "string", minLength: 3, maxLength: 400 }, partyId: { anyOf: [uuid, { type: "null" }] } } },
      },
    },
    async (req, reply) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "expert" || access.expertStatus !== "accepted") throw new HttpError(404, "not_found");
      if (row.status !== "active") throw new HttpError(409, "case_not_active");
      const partyId = req.body.kind === "homework" ? (req.body.partyId ?? null) : null;
      let party: Record<string, any> | null = null;
      if (partyId) {
        party = (await db.query("SELECT * FROM case_parties WHERE id = $1 AND case_id = $2", [partyId, row.id])).rows[0] ?? null;
        if (!party) throw new HttpError(400, "invalid_party");
      }
      const name = await expertName(row.id, c.id);
      const body = req.body.body.trim();
      const { rows } = await db.query(
        "INSERT INTO board_items (case_id, kind, body, party_id, created_by, created_by_name) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [row.id, req.body.kind, body, partyId, c.id, name],
      );
      await d.systemMessage(
        row.id,
        req.body.kind === "agreed"
          ? `${name} added an agreed point to the board: “${body}”`
          : `${name} set a small step for ${party ? first(party.name) : "everyone"}: “${body}”`,
      );
      // homework for someone without an account reaches them by SMS
      if (party && !party.is_owner) {
        await d.sms(req, party.phone, "homework", msg(row.preferred_language, "homework", { case: row.display_name, name, body, link: partyLink(party, row.id) }));
      }
      reply.code(201);
      return { id: rows[0].id };
    },
  );

  app.delete<{ Params: { id: string; itemId: string } }>("/cases/:id/board/:itemId", { schema: { params: itemParams } }, async (req) => {
    const c = requireCaller(req, ["psychologist", "scholar"]);
    const { row, access } = await d.access(req.params.id, c);
    if (access.kind !== "expert" || access.expertStatus !== "accepted") throw new HttpError(404, "not_found");
    const r = await db.query("DELETE FROM board_items WHERE id = $1 AND case_id = $2 AND created_by = $3 RETURNING id", [req.params.itemId, row.id, c.id]);
    if (!r.rows[0]) throw new HttpError(404, "item_not_found", "You can only remove what you added");
    return { ok: true };
  });

  async function markDone(caseId: string, itemId: string, partyId: string | null, done: boolean, anyParty: boolean) {
    const item = (await db.query("SELECT * FROM board_items WHERE id = $1 AND case_id = $2", [itemId, caseId])).rows[0];
    if (!item) throw new HttpError(404, "item_not_found");
    if (item.kind !== "homework") throw new HttpError(409, "not_homework");
    if (!anyParty && item.party_id && item.party_id !== partyId) throw new HttpError(403, "not_yours", "This step belongs to someone else");
    await db.query("UPDATE board_items SET done_at = $2 WHERE id = $1", [itemId, done ? new Date() : null]);
    return item;
  }
  const doneSchema = { type: "object", required: ["done"], additionalProperties: false, properties: { done: { type: "boolean" } } };

  app.post<{ Params: { id: string; itemId: string }; Body: { done: boolean } }>("/cases/:id/board/:itemId/done", { schema: { params: itemParams, body: doneSchema } }, async (req) => {
    const c = requireCaller(req, ["user", "psychologist", "scholar"]);
    const { row, access } = await d.access(req.params.id, c);
    if (row.status !== "active") throw new HttpError(409, "case_not_active");
    if (access.kind === "expert" && access.expertStatus !== "accepted") throw new HttpError(404, "not_found");
    const ownerParty = access.kind === "owner" ? (await db.query("SELECT id FROM case_parties WHERE case_id = $1 AND is_owner", [row.id])).rows[0]?.id ?? null : null;
    await markDone(row.id, req.params.itemId, ownerParty, req.body.done, access.kind === "expert");
    return { ok: true };
  });

  app.get<{ Params: { token: string } }>("/public/party/:token/board", async (req) => {
    const { row } = await d.partyContext(req.params.token);
    return { items: await boardOf(row.id) };
  });
  app.post<{ Params: { token: string; itemId: string }; Body: { done: boolean } }>("/public/party/:token/board/:itemId/done", { schema: { body: doneSchema } }, async (req) => {
    const { party, row } = await d.partyContext(req.params.token);
    if (row.status !== "active") throw new HttpError(409, "case_not_active");
    await markDone(row.id, req.params.itemId, party.id, req.body.done, false);
    return { ok: true };
  });

  // ---------------------------------------------------------------- the understanding note
  async function understandingOf(caseId: string, includeDraft: boolean) {
    const n = (await db.query("SELECT * FROM understanding_notes WHERE case_id = $1", [caseId])).rows[0];
    if (!n || (!n.published_at && !includeDraft)) return { note: null, acks: [] };
    const acks = await db.query(
      `SELECT p.id, p.name, a.acked_at FROM case_parties p LEFT JOIN understanding_acks a ON a.party_id = p.id AND a.case_id = p.case_id WHERE p.case_id = $1 ORDER BY p.ordinal`,
      [caseId],
    );
    return {
      note: { body: n.body, writtenByName: n.written_by_name, publishedAt: n.published_at, updatedAt: n.updated_at },
      acks: n.published_at ? acks.rows.map((a) => ({ partyId: a.id, name: a.name, ackedAt: a.acked_at })) : [],
    };
  }

  app.get<{ Params: { id: string } }>("/cases/:id/understanding", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req);
    const { row, access } = await d.access(req.params.id, c);
    if (access.kind === "expert" && access.expertStatus !== "accepted") throw new HttpError(403, "accept_first");
    return understandingOf(row.id, onPanel(access));
  });

  app.put<{ Params: { id: string }; Body: { body: string } }>(
    "/cases/:id/understanding",
    { schema: { params: idParams, body: { type: "object", required: ["body"], additionalProperties: false, properties: { body: { type: "string", minLength: 20, maxLength: 6000 } } } } },
    async (req) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "expert" || access.expertStatus !== "accepted") throw new HttpError(404, "not_found");
      if (row.status !== "active") throw new HttpError(409, "case_not_active");
      const name = await expertName(row.id, c.id);
      // editing a published note takes it back to a draft: the family acknowledges the new words
      await inTx(db, async (tx) => {
        await tx.query(
          `INSERT INTO understanding_notes (case_id, body, written_by, written_by_name) VALUES ($1,$2,$3,$4)
           ON CONFLICT (case_id) DO UPDATE SET body = EXCLUDED.body, written_by = EXCLUDED.written_by, written_by_name = EXCLUDED.written_by_name, published_at = NULL, updated_at = now()`,
          [row.id, req.body.body.trim(), c.id, name],
        );
        await tx.query("DELETE FROM understanding_acks WHERE case_id = $1", [row.id]);
      });
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string } }>("/cases/:id/understanding/publish", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req, ["psychologist", "scholar"]);
    const { row, access } = await d.access(req.params.id, c);
    if (access.kind !== "expert" || access.expertStatus !== "accepted") throw new HttpError(404, "not_found");
    if (row.status !== "active") throw new HttpError(409, "case_not_active");
    const joints = (await db.query("SELECT count(*)::int AS n FROM sittings WHERE case_id = $1 AND kind = 'joint' AND status = 'completed'", [row.id])).rows[0].n;
    if (!canPublishUnderstanding(joints)) throw new HttpError(409, "too_early", "Share the understanding note after the first family sitting");
    const r = await db.query("UPDATE understanding_notes SET published_at = now() WHERE case_id = $1 AND published_at IS NULL RETURNING written_by_name", [row.id]);
    if (!r.rows[0]) throw new HttpError(409, "nothing_to_publish", "Write the note first, or it is already shared");
    await d.systemMessage(row.id, `${r.rows[0].written_by_name} shared an understanding note with the family. Please read it and acknowledge it.`);
    await d.notify(req, [row.owner_id], "understanding", msg(row.preferred_language, "n_understanding_t"), msg(row.preferred_language, "n_understanding_b"), `/app/cases/${row.id}`);
    const parties = await db.query("SELECT * FROM case_parties WHERE case_id = $1 AND NOT is_owner", [row.id]);
    for (const p of parties.rows) {
      await d.sms(req, p.phone, "understanding", msg(row.preferred_language, "understanding", { case: row.display_name, link: partyLink(p, row.id) }));
    }
    return { ok: true };
  });

  async function acknowledge(caseId: string, partyId: string) {
    const n = (await db.query("SELECT published_at FROM understanding_notes WHERE case_id = $1", [caseId])).rows[0];
    if (!n?.published_at) throw new HttpError(409, "not_published");
    await db.query("INSERT INTO understanding_acks (case_id, party_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [caseId, partyId]);
    const left = await db.query("SELECT count(*)::int AS n FROM case_parties p WHERE p.case_id = $1 AND NOT EXISTS (SELECT 1 FROM understanding_acks a WHERE a.case_id = p.case_id AND a.party_id = p.id)", [caseId]);
    if (left.rows[0].n === 0) await d.systemMessage(caseId, "Everyone has acknowledged the understanding note. 🌱");
  }

  app.post<{ Params: { id: string } }>("/cases/:id/understanding/ack", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req, ["user"]);
    const { row, access } = await d.access(req.params.id, c);
    if (access.kind !== "owner") throw new HttpError(404, "not_found");
    const p = (await db.query("SELECT id FROM case_parties WHERE case_id = $1 AND is_owner", [row.id])).rows[0];
    if (!p) throw new HttpError(409, "not_a_party", "Only the people in the disagreement acknowledge the note");
    await acknowledge(row.id, p.id);
    return { ok: true };
  });

  app.get<{ Params: { token: string } }>("/public/party/:token/understanding", async (req) => {
    const { row } = await d.partyContext(req.params.token);
    return understandingOf(row.id, false);
  });
  app.post<{ Params: { token: string } }>("/public/party/:token/understanding/ack", async (req) => {
    const { party, row } = await d.partyContext(req.params.token);
    await acknowledge(row.id, party.id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- testimonials
  app.get<{ Querystring: { expertId?: string } }>("/public/testimonials", async (req) => {
    const args: unknown[] = [];
    const where = req.query.expertId && /^[0-9a-f-]{36}$/.test(req.query.expertId) ? `AND r.expert_id = $${args.push(req.query.expertId)}` : "";
    const { rows } = await db.query(
      `SELECT r.id, r.expert_id, r.stars, r.testimonial, r.created_at, c.category, e.name AS expert_name, e.kind AS expert_kind
       FROM ratings r JOIN cases c ON c.id = r.case_id LEFT JOIN case_experts e ON e.case_id = r.case_id AND e.expert_id = r.expert_id
       WHERE r.testimonial IS NOT NULL AND NOT r.testimonial_hidden ${where} ORDER BY r.created_at DESC LIMIT 20`,
      args,
    );
    return { testimonials: rows.map((r) => ({ id: r.id, expertId: r.expert_id, expertName: r.expert_name, expertKind: r.expert_kind, stars: r.stars, body: r.testimonial, category: r.category, createdAt: r.created_at })) };
  });

  app.get("/admin/testimonials", async (req) => {
    requireAdmin(req);
    const { rows } = await db.query(
      `SELECT r.id, r.stars, r.testimonial, r.testimonial_hidden, r.created_at, c.code, c.category, e.name AS expert_name
       FROM ratings r JOIN cases c ON c.id = r.case_id LEFT JOIN case_experts e ON e.case_id = r.case_id AND e.expert_id = r.expert_id
       WHERE r.testimonial IS NOT NULL ORDER BY r.created_at DESC LIMIT 200`,
    );
    return { testimonials: rows.map((r) => ({ id: r.id, stars: r.stars, body: r.testimonial, hidden: r.testimonial_hidden, createdAt: r.created_at, caseCode: r.code, category: r.category, expertName: r.expert_name })) };
  });

  app.post<{ Params: { id: string }; Body: { hidden: boolean } }>(
    "/admin/testimonials/:id/hide",
    { schema: { params: idParams, body: { type: "object", required: ["hidden"], properties: { hidden: { type: "boolean" } } } } },
    async (req) => {
      requireAdmin(req);
      const r = await db.query("UPDATE ratings SET testimonial_hidden = $2 WHERE id = $1 AND testimonial IS NOT NULL RETURNING id", [req.params.id, req.body.hidden]);
      if (!r.rows[0]) throw new HttpError(404, "not_found");
      return { ok: true };
    },
  );

  // ---------------------------------------------------------------- the mediator
  app.put<{ Params: { id: string }; Body: { name?: string; phone?: string; remove?: boolean } }>(
    "/cases/:id/mediator",
    {
      schema: {
        params: idParams,
        body: { type: "object", additionalProperties: false, properties: { name: { type: "string", minLength: 2, maxLength: 80 }, phone: { type: "string", maxLength: 20 }, remove: { type: "boolean" } } },
      },
    },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "owner") throw new HttpError(404, "not_found");
      if (!["awaiting_panel", "active"].includes(row.status)) throw new HttpError(409, "case_not_active");
      if (req.body.remove) {
        await db.query("UPDATE cases SET mediator_name = NULL, mediator_phone = NULL WHERE id = $1", [row.id]);
        await d.systemMessage(row.id, "The mediator was removed from this case.");
        return { ok: true };
      }
      if (!req.body.name || !req.body.phone) throw new HttpError(400, "mediator_required", "Add the mediator's name and phone");
      const parties = await db.query("SELECT phone FROM case_parties WHERE case_id = $1", [row.id]);
      const problem = mediatorProblem(req.body.phone, parties.rows.map((p) => p.phone));
      if (problem) throw new HttpError(400, "invalid_mediator", problem);
      const phone = req.body.phone.replace(/[^\d]/g, "").slice(-10);
      const name = req.body.name.trim();
      await db.query("UPDATE cases SET mediator_name = $2, mediator_phone = $3 WHERE id = $1", [row.id, name, phone]);
      await d.systemMessage(row.id, `${name} joins as a trusted mediator. They'll get a message before each panel prep and family sitting.`);
      if (row.status === "active") await welcomeMediator(req, row, name, phone);
      return { ok: true };
    },
  );

  async function welcomeMediator(req: FastifyRequest, row: Record<string, any>, name: string, phone: string) {
    const owner = (await d.users([row.owner_id])).get(row.owner_id);
    await d.sms(req, phone, "mediator_added", msg(row.preferred_language, "mediator_added", { owner: owner?.name ?? "Patch Up", first: first(name), link: mediatorLink(row.id, phone) }));
  }

  async function mediatorContext(token: string) {
    const [caseId] = token.split(".");
    if (!caseId || !/^[0-9a-f-]{36}$/.test(caseId)) throw new HttpError(404, "invalid_link");
    const row = (await db.query("SELECT * FROM cases WHERE id = $1", [caseId])).rows[0];
    if (!row?.mediator_phone) throw new HttpError(404, "invalid_link");
    const want = mediatorToken(caseId, row.mediator_phone, d.linkSecret);
    if (want.length !== token.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(token))) throw new HttpError(404, "invalid_link");
    return row;
  }

  app.get<{ Params: { token: string } }>("/public/mediator/:token", async (req) => {
    const row = await mediatorContext(req.params.token);
    const [parties, experts, sittings, owner] = await Promise.all([
      db.query("SELECT name, relation FROM case_parties WHERE case_id = $1 ORDER BY ordinal", [row.id]),
      db.query("SELECT kind, name, religion FROM case_experts WHERE case_id = $1 AND status = 'accepted'", [row.id]),
      db.query("SELECT id, seq, kind, label, minutes, status, scheduled_at FROM sittings WHERE case_id = $1 AND kind = ANY($2) ORDER BY seq", [row.id, [...MEDIATOR_SITTING_KINDS]]),
      d.users([row.owner_id]),
    ]);
    return {
      mediator: { name: row.mediator_name },
      case: { code: row.code, displayName: row.display_name, title: row.title, category: row.category, status: row.status, deadlineAt: row.deadline_at, language: row.preferred_language, registeredBy: owner.get(row.owner_id)?.name ?? "A family member" },
      parties: parties.rows,
      experts: experts.rows,
      sittings: sittings.rows.map((s) => ({ id: s.id, seq: s.seq, kind: s.kind, label: s.label, minutes: s.minutes, status: s.status, scheduledAt: s.scheduled_at })),
    };
  });

  app.post<{ Params: { token: string; sid: string } }>("/public/mediator/:token/sittings/:sid/join", async (req) => {
    const row = await mediatorContext(req.params.token);
    const s = (await db.query("SELECT * FROM sittings WHERE id = $1 AND case_id = $2", [req.params.sid, row.id])).rows[0];
    if (!s) throw new HttpError(404, "sitting_not_found");
    if (!(MEDIATOR_SITTING_KINDS as readonly string[]).includes(s.kind)) throw new HttpError(403, "not_for_mediator", "The mediator joins panel prep and family sittings");
    return d.joinTicket(row, s, `mediator:${row.id}`, `${row.mediator_name} (mediator)`, "mediator");
  });

  // ---------------------------------------------------------------- rescheduling
  app.post<{ Params: { id: string; sid: string }; Body: { times: string[] } }>(
    "/cases/:id/sittings/:sid/reschedule",
    { schema: { params: sidParams, body: { type: "object", required: ["times"], properties: { times: { type: "array", minItems: 1, maxItems: 5, items: { type: "string", format: "date-time" } } } } } },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "owner" || row.status !== "active") throw new HttpError(409, "case_not_active");
      const s = (await db.query("SELECT * FROM sittings WHERE id = $1 AND case_id = $2", [req.params.sid, row.id])).rows[0];
      if (!s) throw new HttpError(404, "sitting_not_found");
      if (!["scheduled", "paid"].includes(s.status)) throw new HttpError(409, "not_scheduled", "Only a confirmed sitting can be moved");
      if (!canReschedule(new Date(s.scheduled_at), new Date())) throw new HttpError(409, "too_late", `A sitting can be moved up to ${RESCHEDULE_MIN_HOURS} hours before it starts`);
      const times = req.body.times.map((t) => new Date(t));
      const err = validateOptions(times, new Date(), new Date(row.deadline_at));
      if (err) throw new HttpError(400, "invalid_times", err);
      const old = new Date(s.scheduled_at);
      await inTx(db, async (tx) => {
        await tx.query("DELETE FROM slot_options WHERE sitting_id = $1", [s.id]);
        for (const t of times) await tx.query("INSERT INTO slot_options (sitting_id, starts_at) VALUES ($1, $2)", [s.id, t]);
        // a paid sitting stays paid: when the new time is confirmed it is ready to join straight away
        await tx.query("UPDATE sittings SET status = 'proposing', scheduled_at = NULL, was_paid = was_paid OR (status = 'paid' AND billable) WHERE id = $1", [s.id]);
      });
      await d.systemMessage(row.id, `${s.label} (was ${ist(old)} IST) is being moved. The panel will tick the new times that suit them.${s.status === "paid" && s.billable ? " Your payment carries over." : ""}`);
      await d.notify(req, s.expert_ids, "pick_times", "A sitting is being moved", `${s.label}: the family proposed new times.`, `/expert/cases/${row.id}`);
      const parties = await db.query("SELECT * FROM case_parties WHERE id = ANY($1::uuid[]) AND NOT is_owner", [s.party_ids]);
      for (const p of parties.rows) await d.sms(req, p.phone, "sitting_moved", msg(row.preferred_language, "sitting_moved", { case: row.display_name, label: s.label, when: when(old, row.preferred_language) }));
      return { ok: true };
    },
  );

  // ---------------------------------------------------------------- reminders, 24 h and 1 h before
  app.post("/internal/reminders/run", async (req) => {
    requireInternal(req);
    const now = new Date();
    const { rows } = await db.query(
      `SELECT s.*, c.display_name, c.mediator_name, c.mediator_phone, c.preferred_language FROM sittings s JOIN cases c ON c.id = s.case_id
       WHERE c.status = 'active' AND s.status IN ('scheduled','paid') AND s.scheduled_at > now() AND s.scheduled_at <= now() + interval '24 hours'
       ORDER BY s.scheduled_at LIMIT 200`,
    );
    let sent = 0;
    for (const s of rows) {
      const at = new Date(s.scheduled_at);
      const done = await db.query("SELECT kind FROM sitting_reminders WHERE sitting_id = $1 AND scheduled_for = $2", [s.id, at]);
      const due = reminderDue(at, now, new Set(done.rows.map((r) => r.kind)));
      if (!due) continue;
      // the insert is the lock: two sweeps never send the same reminder twice
      const claimed = await db.query("INSERT INTO sitting_reminders (sitting_id, kind, scheduled_for) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING sitting_id", [s.id, due, at]);
      if (!claimed.rows[0]) continue;
      sent++;
      const lead = due === "24h" ? `is tomorrow at ${istTime(at)} IST` : `starts in about an hour (${istTime(at)} IST). The room opens 15 minutes before`;
      // the family hears it in the case's language; the experts (below) in English
      const lang = s.preferred_language;
      const familyText = (link: string, pay: boolean) =>
        msg(lang, due === "24h" ? "reminder_24h" : "reminder_1h", { case: s.display_name, label: s.label, time: timeOf(at, lang), pay: pay && s.status === "scheduled" && s.billable ? msg(lang, "pay_nudge") : "", link });
      const parties = await db.query("SELECT * FROM case_parties WHERE id = ANY($1::uuid[])", [s.party_ids]);
      for (const p of parties.rows) {
        await d.sms(req, p.phone, `reminder_${due}`, familyText(partyLink(p, s.case_id), p.is_owner));
      }
      const experts = await d.users(s.expert_ids);
      for (const e of experts.values()) await d.sms(req, e.phone, `reminder_${due}`, `Patch Up: "${s.label}" ${lead}.`);
      await d.notify(req, s.expert_ids, "reminder", due === "24h" ? "Sitting tomorrow" : "Sitting in an hour", `${s.label} at ${istTime(at)} IST`, `/expert/cases/${s.case_id}`);
      if (s.mediator_phone && (MEDIATOR_SITTING_KINDS as readonly string[]).includes(s.kind)) {
        await d.sms(req, s.mediator_phone, `reminder_${due}`, familyText(mediatorLink(s.case_id, s.mediator_phone), false));
      }
    }
    return { sent };
  });

  // test hook: move a sitting's time so reminders and the reschedule cut-off can be exercised
  app.post<{ Params: { id: string }; Body: { scheduledAt: string } }>("/internal/sittings/:id/time", async (req) => {
    requireInternal(req);
    await db.query("UPDATE sittings SET scheduled_at = $2 WHERE id = $1", [req.params.id, new Date(req.body.scheduledAt)]);
    return { ok: true };
  });

  return { mediatorLink, welcomeMediator };
}
