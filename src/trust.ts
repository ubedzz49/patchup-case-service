// v2 trust and safety routes: rating cards, reports in every direction, stopping a sitting for
// safety, closing a case for conduct (no refund, transcript to every party), recordings and their
// retention. Registered from buildApp with the helpers it already has.
import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { HttpError, requireAdmin, requireCaller, requireInternal, type Caller } from "./http/auth.js";
import { internalCall } from "./http/internal-client.js";
import { inTx } from "./db/pool.js";
import { msg } from "./domain/messages.js";
import { EXPERT_REPORT_REASONS, needsProblemReport, retentionDue, TRANSCRIPT_DAYS, USER_REPORT_REASONS } from "./domain/trust.js";
import { logger } from "./logger.js";
import { keepTestimonial } from "./domain/panel.js";

type Access = { kind: "owner" | "expert" | "admin"; expertStatus?: string };
export interface TrustDeps {
  db: pg.Pool;
  svc: { identity: string; payment: string; meeting: string; notify: string };
  publicUrl: string;
  linkSecret: string;
  access: (caseId: string, c: Caller) => Promise<{ row: Record<string, any>; access: Access }>;
  partyContext: (token: string) => Promise<{ party: Record<string, any>; row: Record<string, any> }>;
  sms: (req: FastifyRequest, phone: string, template: string, body: string) => Promise<unknown>;
  notify: (req: FastifyRequest, userIds: string[], kind: string, title: string, body: string, link: string) => Promise<unknown>;
  systemMessage: (caseId: string, body: string) => Promise<unknown>;
}

const transcriptKey = (secret: string) => crypto.createHash("sha256").update("transcript:" + secret).digest();
export function transcriptToken(caseId: string, secret: string): string {
  return `${caseId}.${crypto.createHmac("sha256", transcriptKey(secret)).update(caseId).digest("base64url").slice(0, 32)}`;
}
export function caseFromTranscriptToken(token: string, secret: string): string | null {
  const [id, mac] = token.split(".");
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const want = transcriptToken(id, secret).split(".")[1];
  return mac.length === want.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want)) ? id : null;
}

const uuid = { type: "string", format: "uuid" };

export function registerTrust(app: FastifyInstance, d: TrustDeps) {
  const { db, svc } = d;

  async function speakerNames(caseId: string) {
    const [e, p] = await Promise.all([
      db.query("SELECT expert_id, name, kind FROM case_experts WHERE case_id = $1", [caseId]),
      db.query("SELECT id, name FROM case_parties WHERE case_id = $1", [caseId]),
    ]);
    const m = new Map<string, string>();
    for (const r of e.rows) m.set(`expert:${r.expert_id}`, `${r.name} (${r.kind === "scholar" ? "scholar" : "psychologist"})`);
    for (const r of p.rows) m.set(`party:${r.id}`, r.name);
    const med = (await db.query("SELECT mediator_name FROM cases WHERE id = $1", [caseId])).rows[0]?.mediator_name;
    if (med) m.set(`mediator:${caseId}`, `${med} (mediator)`);
    return m;
  }

  async function recordingsFor(caseId: string) {
    const [r, names] = await Promise.all([
      internalCall<{ recordings: { id: string; sittingId: string; label: string; identity: string; startedAt: string; url: string }[] }>(svc.meeting, `/internal/recordings?caseId=${caseId}`),
      speakerNames(caseId),
    ]);
    return r.recordings.map((x) => ({ id: x.id, sittingId: x.sittingId, label: x.label, speaker: names.get(x.identity) ?? "Participant", startedAt: x.startedAt, url: x.url }));
  }

  async function openReport(input: { caseId: string; reporterKind: "user" | "expert"; reporterId: string; againstKind: "user" | "expert"; againstId: string; reason: string; details: string; source: string; sittingId?: string }) {
    const { rows } = await db.query(
      `INSERT INTO reports (case_id, reporter_kind, reporter_id, against_kind, against_id, reason, details, source, sitting_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
      [input.caseId, input.reporterKind, input.reporterId, input.againstKind, input.againstId, input.reason, input.details.trim(), input.source, input.sittingId ?? null],
    );
    if (!rows[0]) throw new HttpError(409, "report_open", "You already have an open report about this person. Our team is looking at it.");
    return rows[0].id as string;
  }

  // ---- ratings: one card per expert, after the case closes
  app.post<{ Params: { id: string }; Body: { expertId: string; stars: number; comment?: string; testimonial?: string; problem?: { reason: string; details: string } } }>(
    "/cases/:id/ratings",
    {
      schema: {
        params: { type: "object", properties: { id: uuid } },
        body: {
          type: "object",
          required: ["expertId", "stars"],
          additionalProperties: false,
          properties: {
            expertId: uuid,
            stars: { type: "integer", minimum: 1, maximum: 5 },
            comment: { type: "string", maxLength: 1000 },
            testimonial: { type: "string", maxLength: 600 },
            problem: { type: "object", required: ["reason", "details"], properties: { reason: { type: "string", enum: [...USER_REPORT_REASONS] }, details: { type: "string", minLength: 10, maxLength: 2000 } } },
          },
        },
      },
    },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "owner") throw new HttpError(404, "not_found");
      if (row.status !== "closed") throw new HttpError(409, "not_closed", "You can rate your panel once the case is closed");
      const e = await db.query("SELECT 1 FROM case_experts WHERE case_id = $1 AND expert_id = $2 AND status = 'accepted'", [row.id, req.body.expertId]);
      if (!e.rows[0]) throw new HttpError(400, "not_on_panel");
      if (needsProblemReport(req.body.stars) && !req.body.problem) throw new HttpError(400, "problem_required", "Tell us what went wrong so we can look into it");
      const inserted = await inTx(db, async (tx) => {
        const r = await tx.query("INSERT INTO ratings (case_id, expert_id, rater_id, stars, comment, testimonial) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id", [
          row.id, req.body.expertId, c.id, req.body.stars, req.body.comment?.trim() ?? "", keepTestimonial(req.body.stars, req.body.testimonial),
        ]);
        return !!r.rows[0];
      });
      if (!inserted) throw new HttpError(409, "already_rated");
      await internalCall(svc.identity, "/internal/experts/rated", { body: { expertId: req.body.expertId, caseId: row.id, stars: req.body.stars } });
      let reportId: string | null = null;
      if (needsProblemReport(req.body.stars) && req.body.problem) {
        reportId = await openReport({ caseId: row.id, reporterKind: "user", reporterId: c.id, againstKind: "expert", againstId: req.body.expertId, reason: req.body.problem.reason, details: req.body.problem.details, source: "rating" }).catch(() => null);
      }
      return { ok: true, reportId };
    },
  );

  app.get<{ Params: { id: string } }>("/cases/:id/ratings", async (req) => {
    const c = requireCaller(req);
    const { row } = await d.access(req.params.id, c);
    const { rows } = await db.query("SELECT expert_id, stars, comment, created_at FROM ratings WHERE case_id = $1", [row.id]);
    return { ratings: rows.map((r) => ({ expertId: r.expert_id, stars: r.stars, comment: r.comment, createdAt: r.created_at })) };
  });

  // ---- reports: the family about an expert, an expert about the family
  app.post<{ Params: { id: string }; Body: { expertId?: string; reason: string; details: string } }>(
    "/cases/:id/reports",
    { schema: { params: { type: "object", properties: { id: uuid } }, body: { type: "object", required: ["reason", "details"], properties: { expertId: uuid, reason: { type: "string", maxLength: 40 }, details: { type: "string", minLength: 10, maxLength: 2000 } } } } },
    async (req) => {
      const c = requireCaller(req, ["user", "psychologist", "scholar"]);
      const { row, access } = await d.access(req.params.id, c);
      let id: string;
      if (access.kind === "owner") {
        if (!USER_REPORT_REASONS.includes(req.body.reason as never)) throw new HttpError(400, "invalid_reason");
        const e = await db.query("SELECT 1 FROM case_experts WHERE case_id = $1 AND expert_id = $2 AND status = 'accepted'", [row.id, req.body.expertId ?? null]);
        if (!e.rows[0]) throw new HttpError(400, "not_on_panel");
        id = await openReport({ caseId: row.id, reporterKind: "user", reporterId: c.id, againstKind: "expert", againstId: req.body.expertId!, reason: req.body.reason, details: req.body.details, source: "manual" });
      } else if (access.kind === "expert" && access.expertStatus === "accepted") {
        if (!EXPERT_REPORT_REASONS.includes(req.body.reason as never)) throw new HttpError(400, "invalid_reason");
        id = await openReport({ caseId: row.id, reporterKind: "expert", reporterId: c.id, againstKind: "user", againstId: row.owner_id, reason: req.body.reason, details: req.body.details, source: "manual" });
      } else throw new HttpError(403, "not_allowed");
      return { ok: true, reportId: id };
    },
  );

  // ---- an expert stops a sitting for safety: the room ends now and a report opens
  app.post<{ Params: { id: string; sid: string }; Body: { reason: string; details: string } }>(
    "/cases/:id/sittings/:sid/stop",
    { schema: { params: { type: "object", properties: { id: uuid, sid: uuid } }, body: { type: "object", required: ["reason", "details"], properties: { reason: { type: "string", enum: [...EXPERT_REPORT_REASONS] }, details: { type: "string", minLength: 10, maxLength: 2000 } } } } },
    async (req) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind !== "expert" || access.expertStatus !== "accepted") throw new HttpError(403, "not_on_panel");
      const s = (await db.query("SELECT * FROM sittings WHERE id = $1 AND case_id = $2", [req.params.sid, row.id])).rows[0];
      if (!s) throw new HttpError(404, "sitting_not_found");
      if (!s.expert_ids.includes(c.id)) throw new HttpError(403, "not_in_sitting");
      if (s.status !== "paid") throw new HttpError(409, "not_open");
      await db.query("UPDATE sittings SET stopped_reason = $2 WHERE id = $1", [s.id, req.body.reason]);
      const reportId = await openReport({ caseId: row.id, reporterKind: "expert", reporterId: c.id, againstKind: "user", againstId: row.owner_id, reason: req.body.reason, details: req.body.details, source: "stopped_sitting", sittingId: s.id }).catch(
        (e) => (e instanceof HttpError && e.code === "report_open" ? null : Promise.reject(e)),
      );
      await internalCall(svc.meeting, "/internal/rooms/end", { body: { sittingId: s.id } });
      await d.systemMessage(row.id, `${s.label} was stopped early by the panel. Our team will review it.`);
      return { ok: true, reportId };
    },
  );

  // ---- admin reports queue
  app.get<{ Querystring: { status?: string } }>("/admin/reports", async (req) => {
    requireAdmin(req);
    const status = req.query.status ?? "open";
    const { rows } = await db.query(
      `SELECT r.*, c.display_name AS case_title, c.code AS case_code, c.status AS case_status FROM reports r JOIN cases c ON c.id = r.case_id
       WHERE r.status = $1 ORDER BY r.created_at ASC LIMIT 200`,
      [status],
    );
    const names = new Map<string, string>();
    for (const r of rows) {
      const n = await speakerNames(r.case_id);
      const owner = (await db.query("SELECT name FROM case_parties WHERE case_id = $1 AND is_owner", [r.case_id])).rows[0]?.name ?? "The family";
      names.set(`${r.case_id}:user`, owner);
      for (const [k, v] of n) names.set(`${r.case_id}:${k}`, v);
    }
    const label = (r: any, kind: string, id: string) => (kind === "user" ? names.get(`${r.case_id}:user`) : names.get(`${r.case_id}:expert:${id}`)) ?? kind;
    return {
      reports: rows.map((r) => ({
        id: r.id, caseId: r.case_id, caseCode: r.case_code, caseTitle: r.case_title, caseStatus: r.case_status, reason: r.reason, details: r.details, source: r.source, status: r.status,
        reporter: { kind: r.reporter_kind, id: r.reporter_id, name: label(r, r.reporter_kind, r.reporter_id) },
        against: { kind: r.against_kind, id: r.against_id, name: label(r, r.against_kind, r.against_id) },
        adminNote: r.admin_note, createdAt: r.created_at, resolvedAt: r.resolved_at,
      })),
    };
  });

  // evidence for one report: the chat, the sittings and the recordings
  app.get<{ Params: { id: string } }>("/admin/reports/:id", { schema: { params: { type: "object", properties: { id: uuid } } } }, async (req) => {
    requireAdmin(req);
    const r = (await db.query("SELECT * FROM reports WHERE id = $1", [req.params.id])).rows[0];
    if (!r) throw new HttpError(404, "not_found");
    const [messages, sittings, recordings] = await Promise.all([
      db.query("SELECT sender_kind, sender_name, body, created_at FROM messages WHERE case_id = $1 ORDER BY id", [r.case_id]),
      db.query("SELECT id, label, status, scheduled_at, actual_minutes, no_join, stopped_reason FROM sittings WHERE case_id = $1 ORDER BY seq", [r.case_id]),
      recordingsFor(r.case_id).catch((err) => (logger.warn({ err: err.message }, "recordings unavailable"), [])),
    ]);
    return { messages: messages.rows, sittings: sittings.rows, recordings };
  });

  app.post<{ Params: { id: string }; Body: { decision: "confirm" | "dismiss"; note: string } }>(
    "/admin/reports/:id/resolve",
    { schema: { params: { type: "object", properties: { id: uuid } }, body: { type: "object", required: ["decision", "note"], properties: { decision: { type: "string", enum: ["confirm", "dismiss"] }, note: { type: "string", minLength: 3, maxLength: 1000 } } } } },
    async (req) => {
      requireAdmin(req);
      const r = (await db.query("UPDATE reports SET status = $2, admin_note = $3, resolved_at = now() WHERE id = $1 AND status = 'open' RETURNING *", [
        req.params.id, req.body.decision === "confirm" ? "confirmed" : "dismissed", req.body.note.trim(),
      ])).rows[0];
      if (!r) throw new HttpError(409, "not_open");
      const cs = (await db.query("SELECT * FROM cases WHERE id = $1", [r.case_id])).rows[0];
      let closed = false;
      if (req.body.decision === "confirm" && r.against_kind === "user" && cs.status === "active") {
        await closeForConduct(req, cs);
        closed = true;
      } else if (req.body.decision === "confirm" && r.against_kind === "expert") {
        await d.notify(req, [r.against_id], "report_confirmed", "A report about you was upheld", req.body.note.trim(), `/expert/cases/${cs.id}`);
      }
      return { ok: true, caseClosed: closed };
    },
  );

  // the family broke the conduct terms they agreed to: close with no refund (paid sittings are
  // settled to the panel as if held), and every party gets the chat transcript by SMS
  async function closeForConduct(req: FastifyRequest, cs: Record<string, any>) {
    await inTx(db, async (tx) => {
      await tx.query("UPDATE sittings SET status = 'cancelled' WHERE case_id = $1 AND status IN ('planned','proposing','scheduled','paid')", [cs.id]);
      await tx.query("UPDATE cases SET status = 'closed', outcome = 'violation', closing_note = 'Closed for a breach of the conduct terms', closed_at = now() WHERE id = $1", [cs.id]);
    });
    const experts = await db.query("SELECT expert_id, no_shows FROM case_experts WHERE case_id = $1 AND status = 'accepted'", [cs.id]);
    await internalCall(svc.payment, "/internal/cases/close", { body: { caseId: cs.id, forfeit: true } });
    await internalCall(svc.identity, "/internal/experts/case-closed", { body: { caseId: cs.id, outcome: "violation", experts: experts.rows.map((e) => ({ id: e.expert_id, noShows: e.no_shows })) } });
    await d.systemMessage(cs.id, "This case was closed because the conduct terms were broken. As agreed in the terms, there is no refund.");
    const link = `${d.publicUrl}/t/${transcriptToken(cs.id, d.linkSecret)}`;
    const parties = await db.query("SELECT phone FROM case_parties WHERE case_id = $1", [cs.id]);
    for (const p of parties.rows) await d.sms(req, p.phone, "conduct_closed", msg(cs.preferred_language, "conduct_closed", { case: cs.display_name, link }));
    await d.notify(req, [cs.owner_id], "case_closed", msg(cs.preferred_language, "n_closed_review_t"), cs.display_name, `/app/cases/${cs.id}`);
    await d.notify(req, experts.rows.map((e) => e.expert_id), "case_closed", "Case closed after review", cs.display_name, `/expert/cases/${cs.id}`);
  }

  // ---- transcript link sent after a conduct closure (no account needed)
  app.get<{ Params: { token: string } }>("/public/transcript/:token", async (req) => {
    const caseId = caseFromTranscriptToken(req.params.token, d.linkSecret);
    if (!caseId) throw new HttpError(404, "invalid_link");
    const cs = (await db.query("SELECT id, title, display_name, code, outcome, closed_at FROM cases WHERE id = $1", [caseId])).rows[0];
    if (!cs || cs.outcome !== "violation") throw new HttpError(404, "invalid_link");
    if (Date.now() - new Date(cs.closed_at).getTime() > TRANSCRIPT_DAYS * 86_400_000) throw new HttpError(410, "expired", "This link has expired");
    const m = await db.query("SELECT sender_kind, sender_name, body, created_at FROM messages WHERE case_id = $1 ORDER BY id", [caseId]);
    return { case: { title: cs.display_name, code: cs.code, closedAt: cs.closed_at }, messages: m.rows };
  });

  // ---- recordings: panel and admin always; the family and parties only if the family chose to share
  app.get<{ Params: { id: string } }>("/cases/:id/recordings", async (req) => {
    const c = requireCaller(req);
    const { row, access } = await d.access(req.params.id, c);
    if (access.kind === "expert" && access.expertStatus !== "accepted") throw new HttpError(403, "accept_first");
    if (access.kind === "owner" && !row.share_recordings) return { shared: false, recordings: [], purgedAt: row.recordings_purged_at };
    return { shared: true, recordings: row.recordings_purged_at ? [] : await recordingsFor(row.id), purgedAt: row.recordings_purged_at };
  });

  app.get<{ Params: { token: string } }>("/public/party/:token/recordings", async (req) => {
    const { party, row } = await d.partyContext(req.params.token);
    if (!row.share_recordings) return { shared: false, recordings: [] };
    const sittings = await db.query("SELECT id FROM sittings WHERE case_id = $1 AND $2 = ANY(party_ids)", [row.id, party.id]);
    const mine = new Set(sittings.rows.map((s) => s.id));
    const all = row.recordings_purged_at ? [] : await recordingsFor(row.id);
    return { shared: true, recordings: all.filter((r) => mine.has(r.sittingId)), purgedAt: row.recordings_purged_at };
  });

  // ---- retention: delete recordings RETENTION after the last meeting of a closed case
  async function runRetention(graceMs: number) {
    const { rows } = await db.query(
      `SELECT c.id, GREATEST(c.closed_at, COALESCE(max(s.completed_at), c.closed_at)) AS last_at,
         EXISTS (SELECT 1 FROM reports r WHERE r.case_id = c.id AND r.status = 'open') AS held
       FROM cases c LEFT JOIN sittings s ON s.case_id = c.id
       WHERE c.closed_at IS NOT NULL AND c.recordings_purged_at IS NULL
       GROUP BY c.id LIMIT 100`,
    );
    const purged: string[] = [];
    for (const r of rows) {
      if (!retentionDue(new Date(r.last_at), new Date(), graceMs, r.held)) continue;
      await internalCall(svc.meeting, "/internal/recordings/purge", { body: { caseId: r.id } });
      await db.query("UPDATE cases SET recordings_purged_at = now() WHERE id = $1", [r.id]);
      purged.push(r.id);
    }
    return purged;
  }
  app.post<{ Body: { graceMinutes?: number } }>("/internal/retention/run", async (req) => {
    requireInternal(req);
    return { purged: await runRetention((req.body?.graceMinutes ?? retentionHours() * 60) * 60_000) };
  });
  return { runRetention };
}

export const retentionHours = () => Number(process.env.RECORDING_RETENTION_HOURS ?? 72);
