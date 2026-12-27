// v5 Scale: expert availability and suggested sitting times, admin analytics, and the bridge to
// meeting-service's AI transcripts (speaker names in, drafts out to the panel)
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { HttpError, requireAdmin, requireCaller, requireInternal, type Caller } from "./http/auth.js";
import { internalCall } from "./http/internal-client.js";
import { DEFAULT_WEEKLY, suggestSlots, weeklyProblem, type Weekly } from "./domain/availability.js";

type Access = { kind: "owner" | "expert" | "admin"; expertStatus?: string };
export interface ScaleDeps {
  db: pg.Pool;
  svc: { payment: string; meeting: string };
  access: (caseId: string, c: Caller) => Promise<{ row: Record<string, any>; access: Access }>;
}

const uuid = { type: "string", format: "uuid" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// suggestions start a few hours out so every expert sees the request in time
const LEAD_MS = 3 * 3600_000;
const CLOSED_OUTCOMES = ["resolved", "partly", "unresolved", "party_no_show", "expired"];

export function registerScale(app: FastifyInstance, d: ScaleDeps) {
  const { db } = d;
  const onPanel = (a: Access) => a.kind === "admin" || (a.kind === "expert" && a.expertStatus === "accepted");

  // ---- availability (experts)
  app.get("/experts/me/availability", async (req) => {
    const c = requireCaller(req, ["psychologist", "scholar"]);
    const { rows } = await db.query("SELECT weekly, away::text[] AS away FROM expert_availability WHERE expert_id = $1", [c.id]);
    return rows[0] ? { isSet: true, weekly: rows[0].weekly, away: rows[0].away } : { isSet: false, weekly: DEFAULT_WEEKLY, away: [] };
  });

  app.put<{ Body: { weekly: Weekly; away: string[] } }>(
    "/experts/me/availability",
    { schema: { body: { type: "object", required: ["weekly", "away"], additionalProperties: false, properties: { weekly: { type: "object" }, away: { type: "array", maxItems: 60, items: { type: "string", pattern: DATE.source } } } } } },
    async (req) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const problem = weeklyProblem(req.body.weekly);
      if (problem) throw new HttpError(400, "invalid_hours", problem);
      if (!Object.values(req.body.weekly).some((w) => w.length)) throw new HttpError(400, "invalid_hours", "Add at least one block of time in the week");
      const away = [...new Set(req.body.away)].sort();
      await db.query(
        `INSERT INTO expert_availability (expert_id, weekly, away) VALUES ($1,$2,$3)
         ON CONFLICT (expert_id) DO UPDATE SET weekly = EXCLUDED.weekly, away = EXCLUDED.away, updated_at = now()`,
        [c.id, JSON.stringify(req.body.weekly), away],
      );
      return { ok: true, isSet: true, weekly: req.body.weekly, away };
    },
  );

  // ---- suggested times for one sitting (the family, or an admin helping them)
  app.get<{ Params: { id: string; sid: string } }>(
    "/cases/:id/sittings/:sid/suggestions",
    { schema: { params: { type: "object", properties: { id: uuid, sid: uuid } } } },
    async (req) => {
      const c = requireCaller(req);
      const { row, access } = await d.access(req.params.id, c);
      if (access.kind === "expert") throw new HttpError(403, "owner_only");
      const s = (await db.query("SELECT * FROM sittings WHERE id = $1 AND case_id = $2", [req.params.sid, row.id])).rows[0];
      if (!s) throw new HttpError(404, "not_found");
      if (row.status !== "active" || !["planned", "proposing"].includes(s.status)) return { slots: [], unset: [] };
      const [hours, names, busy] = await Promise.all([
        db.query("SELECT expert_id, weekly, away::text[] AS away FROM expert_availability WHERE expert_id = ANY($1::uuid[])", [s.expert_ids]),
        db.query("SELECT expert_id, name FROM case_experts WHERE case_id = $1 AND expert_id = ANY($2::uuid[])", [row.id, s.expert_ids]),
        // anything already booked for these experts or for this family, in any case
        db.query(
          `SELECT scheduled_at, minutes FROM sittings WHERE status IN ('scheduled','paid') AND scheduled_at > now() - interval '3 hours'
             AND id <> $1 AND (expert_ids && $2::uuid[] OR case_id = $3)`,
          [s.id, s.expert_ids, row.id],
        ),
      ]);
      const byId = new Map(hours.rows.map((h) => [h.expert_id, h]));
      const experts = (s.expert_ids as string[]).map((id) => ({ id, weekly: byId.get(id)?.weekly ?? null, away: byId.get(id)?.away ?? [] }));
      const slots = suggestSlots({
        earliest: Date.now() + LEAD_MS,
        deadline: new Date(row.deadline_at).getTime(),
        minutes: s.minutes,
        experts,
        busy: busy.rows.map((b) => ({ start: new Date(b.scheduled_at).getTime(), end: new Date(b.scheduled_at).getTime() + b.minutes * 60_000 })),
      });
      return { slots, unset: names.rows.filter((n) => !byId.has(n.expert_id)).map((n) => n.name) };
    },
  );

  // ---- AI drafts for the panel (transcript + summary per sitting, from meeting-service)
  app.get<{ Params: { id: string } }>("/cases/:id/ai-notes", { schema: { params: { type: "object", properties: { id: uuid } } } }, async (req) => {
    const c = requireCaller(req);
    const { row, access } = await d.access(req.params.id, c);
    if (!onPanel(access)) throw new HttpError(404, "not_found");
    return internalCall<{ notes: unknown[] }>(d.svc.meeting, `/internal/ai-notes?caseId=${row.id}`);
  });

  // who is who in a sitting's recordings, for transcript lines ("Sana:", "Dr. Meera Kapoor (psychologist):")
  app.get<{ Params: { id: string } }>("/internal/sittings/:id/speakers", async (req) => {
    requireInternal(req);
    const s = (await db.query("SELECT case_id, label, kind FROM sittings WHERE id = $1", [req.params.id])).rows[0];
    if (!s) throw new HttpError(404, "not_found");
    const [e, p, cs] = await Promise.all([
      db.query("SELECT expert_id, name, kind FROM case_experts WHERE case_id = $1", [s.case_id]),
      db.query("SELECT id, name FROM case_parties WHERE case_id = $1", [s.case_id]),
      db.query("SELECT mediator_name, category FROM cases WHERE id = $1", [s.case_id]),
    ]);
    const names: Record<string, string> = {};
    for (const r of e.rows) names[`expert:${r.expert_id}`] = `${r.name} (${r.kind === "scholar" ? "scholar" : "psychologist"})`;
    for (const r of p.rows) names[`party:${r.id}`] = r.name;
    if (cs.rows[0]?.mediator_name) names[`mediator:${s.case_id}`] = `${cs.rows[0].mediator_name} (mediator)`;
    return { caseId: s.case_id, label: s.label, kind: s.kind, category: cs.rows[0]?.category, names };
  });

  // ---- admin analytics: counts cases, never minutes
  app.get("/admin/analytics", async (req) => {
    requireAdmin(req);
    const [cases, langs, calls, revenue] = await Promise.all([
      db.query(
        `SELECT c.id, c.category, c.status, c.outcome, c.activated_at IS NOT NULL AS panel_ready,
           (SELECT count(*)::int FROM case_parties p WHERE p.case_id = c.id) AS people,
           EXISTS (SELECT 1 FROM sittings s WHERE s.case_id = c.id AND s.kind = 'one_on_one' AND s.status = 'completed') AS one_on_one,
           EXISTS (SELECT 1 FROM sittings s WHERE s.case_id = c.id AND s.kind = 'joint' AND s.status = 'completed') AS joint
         FROM cases c`,
      ),
      db.query("SELECT preferred_language AS language, count(*)::int AS n FROM cases GROUP BY preferred_language ORDER BY n DESC"),
      db.query(
        `SELECT kind, count(*)::int AS requested, count(*) FILTER (WHERE status = 'done')::int AS done,
           (SELECT count(*)::int FROM cases WHERE intake_callback_id IS NOT NULL) AS linked
         FROM callbacks GROUP BY kind`,
      ),
      internalCall<{ cases: { caseId: string; collectedPaise: number; refundedPaise: number; platformPaise: number }[] }>(d.svc.payment, "/internal/revenue/by-case").catch(() => ({ cases: [] })),
    ]);
    const money = new Map(revenue.cases.map((r) => [r.caseId, r]));
    const rows = cases.rows;

    const byCategory = new Map<string, { category: string; registered: number; closed: number; resolved: number; partly: number; unresolved: number; noShow: number; expired: number; collectedPaise: number; platformPaise: number }>();
    for (const r of rows) {
      const b = byCategory.get(r.category) ?? { category: r.category, registered: 0, closed: 0, resolved: 0, partly: 0, unresolved: 0, noShow: 0, expired: 0, collectedPaise: 0, platformPaise: 0 };
      b.registered++;
      if (CLOSED_OUTCOMES.includes(r.outcome)) b.closed++;
      if (r.outcome === "resolved") b.resolved++;
      if (r.outcome === "partly") b.partly++;
      if (r.outcome === "unresolved") b.unresolved++;
      if (r.outcome === "party_no_show") b.noShow++;
      if (r.outcome === "expired") b.expired++;
      const m = money.get(r.id);
      if (m) {
        b.collectedPaise += m.collectedPaise - m.refundedPaise;
        b.platformPaise += m.platformPaise;
      }
      byCategory.set(r.category, b);
    }
    const rate = (resolved: number, closed: number) => (closed ? Math.round((resolved / closed) * 100) : null);

    // how far each case got. Steps are cumulative: a case that reached a family sitting (or mended)
    // counts as past the earlier steps even if, say, its one-on-ones were skipped
    const mendedCase = (r: (typeof rows)[number]) => ["resolved", "partly"].includes(r.outcome);
    const reachedFamily = (r: (typeof rows)[number]) => !!r.joint || mendedCase(r);
    const reachedFirst = (r: (typeof rows)[number]) => !!r.one_on_one || reachedFamily(r);
    const reachedPanel = (r: (typeof rows)[number]) => !!r.panel_ready || reachedFirst(r);
    const ended = rows.filter((r) => r.status === "closed" || r.status === "cancelled");
    const stoppedAt = (r: (typeof rows)[number]) =>
      !reachedPanel(r) ? "before_panel" : !reachedFirst(r) ? "before_first_call" : !reachedFamily(r) ? "before_family_sitting" : "after_family_sitting";
    const stops: Record<string, number> = { before_panel: 0, before_first_call: 0, before_family_sitting: 0, after_family_sitting: 0 };
    for (const r of ended.filter((x) => !["resolved", "partly"].includes(x.outcome))) stops[stoppedAt(r)]++;

    const closedAll = rows.filter((r) => CLOSED_OUTCOMES.includes(r.outcome));
    const resolvedAll = closedAll.filter((r) => ["resolved", "partly"].includes(r.outcome));
    return {
      totals: {
        registered: rows.length,
        awaitingPanel: rows.filter((r) => r.status === "awaiting_panel").length,
        active: rows.filter((r) => r.status === "active").length,
        closed: closedAll.length,
        resolutionRate: rate(resolvedAll.length, closedAll.length),
        groupCases: rows.filter((r) => r.people > 2).length,
        conductClosures: rows.filter((r) => r.outcome === "violation").length,
      },
      funnel: [
        { step: "registered", cases: rows.length },
        { step: "panel_ready", cases: rows.filter(reachedPanel).length },
        { step: "first_call", cases: rows.filter(reachedFirst).length },
        { step: "family_sitting", cases: rows.filter(reachedFamily).length },
        { step: "mended", cases: rows.filter(mendedCase).length },
      ],
      dropOff: stops,
      byCategory: [...byCategory.values()].map((b) => ({ ...b, resolutionRate: rate(b.resolved + b.partly, b.closed) })).sort((a, b) => b.registered - a.registered),
      languages: langs.rows.map((l) => ({ language: l.language, cases: l.n })),
      calls: calls.rows.map((c) => ({ kind: c.kind, requested: c.requested, done: c.done, linkedCases: c.linked })),
    };
  });
}
