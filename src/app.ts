import crypto from "node:crypto";
import Fastify, { type FastifyRequest } from "fastify";
import type pg from "pg";
import { errorHandler, HttpError, isAdmin, requireAdmin, requireCaller, requireInternal, type Caller } from "./http/auth.js";
import { internalCall } from "./http/internal-client.js";
import { inTx } from "./db/pool.js";
import { CASE_DAYS, CATEGORIES, LANGUAGES, MAX_PARTIES, SCHOLAR_RELIGIONS, SUBTYPES } from "./domain/catalog.js";
import { screen, type ScreeningAnswers } from "./domain/screening.js";
import { buildPlan } from "./domain/plan.js";
import { confirmable, joinWindowOpen, validateOptions } from "./domain/scheduling.js";
import { downloadUrl, uploadUrl } from "./s3.js";
import { registerTrust } from "./trust.js";
import { registerStall } from "./stall.js";
import { partyLinkExpired } from "./domain/trust.js";
import { caseCode, caseName } from "./domain/naming.js";
import { MEDIATOR_SITTING_KINDS, mediatorProblem } from "./domain/panel.js";
import { registerPanelTools } from "./panel-tools.js";
import { registerCallbacks } from "./callbacks.js";
import { registerScale } from "./scale.js";
import { msg, siteLang, when } from "./domain/messages.js";
import { TOGETHER_OUTCOMES, MENDED_OUTCOMES, topPartners, type Partner } from "./domain/together.js";

const UPLOADS = process.env.UPLOADS_BUCKET ?? "patchup-uploads";
const TERMS_VERSION = "2026-12-27";
const svc = {
  identity: process.env.IDENTITY_SERVICE_URL ?? "http://identity-service:4000",
  payment: process.env.PAYMENT_SERVICE_URL ?? "http://payment-service:4002",
  meeting: process.env.MEETING_SERVICE_URL ?? "http://meeting-service:4003",
  notify: process.env.NOTIFY_SERVICE_URL ?? "http://notify-service:4004",
};
const PUBLIC_URL = process.env.PUBLIC_URL ?? "http://localhost:8089";

// party links carry partyId + an hmac, so nothing secret is stored and a link can be re-sent
// in every sitting SMS; a closed case stops the link from joining anything
const linkKey = () => crypto.createHash("sha256").update("party-link:" + (process.env.INTERNAL_SERVICE_TOKEN ?? "")).digest();
export function partyToken(partyId: string): string {
  const mac = crypto.createHmac("sha256", linkKey()).update(partyId).digest("base64url").slice(0, 32);
  return `${partyId}.${mac}`;
}
export function partyFromToken(token: string): string | null {
  const [id, mac] = token.split(".");
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const want = partyToken(id).split(".")[1];
  return mac.length === want.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want)) ? id : null;
}

const ist = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(d);

interface UserRow {
  id: string;
  name: string | null;
  phone: string;
  role: string;
  religion: string | null;
  status: string;
  rate_paise: number | null;
  verification: string | null;
}

type Access = { kind: "owner" | "expert" | "admin"; expertStatus?: string };

export function buildApp(db: pg.Pool) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });
  // assigned once the v3 routes are registered (below); used by activation and confirmation
  let panel!: ReturnType<typeof registerPanelTools>;
  const callbacks = registerCallbacks(app, { db, uploads: UPLOADS, sms: (req, phone, template, body) => internalCall(svc.notify, "/internal/sms", { body: { phone, template, body } }).catch((e) => req.log.warn({ err: e.message, template }, "sms failed")) });
  app.setErrorHandler(errorHandler);
  app.get("/healthz", async () => ({ ok: true }));

  const users = async (ids: string[]): Promise<Map<string, UserRow>> => {
    if (!ids.length) return new Map();
    const r = await internalCall<{ users: UserRow[] }>(svc.identity, "/internal/users/batch", { body: { ids } });
    return new Map(r.users.map((u) => [u.id, u]));
  };
  // notices are best effort: a failed SMS must never undo a case action
  const sms = (req: FastifyRequest, phone: string, template: string, body: string) =>
    internalCall(svc.notify, "/internal/sms", { body: { phone, template, body } }).catch((e) => req.log.warn({ err: e.message, template }, "sms failed"));
  const notify = (req: FastifyRequest, userIds: string[], kind: string, title: string, body: string, link: string) =>
    userIds.length
      ? internalCall(svc.notify, "/internal/notifications", { body: { userIds, kind, title, body, link } }).catch((e) => req.log.warn({ err: e.message, kind }, "notification failed"))
      : Promise.resolve();
  const systemMessage = (caseId: string, body: string) =>
    db.query("INSERT INTO messages (case_id, sender_id, sender_kind, sender_name, body) VALUES ($1, $1, 'system', 'Patch Up', $2)", [caseId, body]);

  async function access(caseId: string, c: Caller): Promise<{ row: Record<string, any>; access: Access }> {
    const { rows } = await db.query("SELECT * FROM cases WHERE id = $1", [caseId]);
    if (!rows[0]) throw new HttpError(404, "not_found");
    if (isAdmin(c)) return { row: rows[0], access: { kind: "admin" } };
    if (rows[0].owner_id === c.id) return { row: rows[0], access: { kind: "owner" } };
    const e = await db.query("SELECT status FROM case_experts WHERE case_id = $1 AND expert_id = $2 AND status IN ('invited','accepted')", [caseId, c.id]);
    if (e.rows[0]) return { row: rows[0], access: { kind: "expert", expertStatus: e.rows[0].status } };
    throw new HttpError(404, "not_found");
  }

  async function caseView(row: Record<string, any>, a: Access, viewerId: string) {
    const [parties, experts, sittings, options] = await Promise.all([
      db.query("SELECT * FROM case_parties WHERE case_id = $1 ORDER BY ordinal", [row.id]),
      db.query("SELECT * FROM case_experts WHERE case_id = $1 AND status <> 'replaced' ORDER BY kind DESC, created_at", [row.id]),
      db.query("SELECT * FROM sittings WHERE case_id = $1 ORDER BY seq", [row.id]),
      db.query(
        `SELECT o.id, o.sitting_id, o.starts_at, COALESCE(array_agg(p.expert_id) FILTER (WHERE p.expert_id IS NOT NULL), '{}') AS picked_by
         FROM slot_options o JOIN sittings s ON s.id = o.sitting_id LEFT JOIN slot_picks p ON p.option_id = o.id
         WHERE s.case_id = $1 GROUP BY o.id ORDER BY o.starts_at`,
        [row.id],
      ),
    ]);
    const seePhones = a.kind !== "expert";
    const ownerParty = parties.rows.find((p) => p.is_owner);
    const jointsDone = sittings.rows.filter((s) => s.kind === "joint" && s.status === "completed").length;
    return {
      id: row.id,
      code: row.code,
      displayName: row.display_name,
      title: row.title,
      category: row.category,
      subType: row.sub_type,
      description: row.description,
      sinceText: row.since_text,
      hopedOutcome: row.hoped_outcome,
      preferredLanguage: row.preferred_language,
      wantsScholar: row.wants_scholar,
      shareRecordings: row.share_recordings,
      voiceNoteUrl: row.voice_note_key ? await downloadUrl(UPLOADS, row.voice_note_key) : null,
      status: row.status,
      outcome: row.outcome,
      closingNote: row.closing_note,
      createdAt: row.created_at,
      activatedAt: row.activated_at,
      deadlineAt: row.deadline_at,
      closedAt: row.closed_at,
      stalledAt: row.stalled_at,
      extendedAt: row.extended_at,
      forfeited: row.forfeited,
      intakeCall: await callbacks.intakeView(row.intake_callback_id),
      mediator: row.mediator_name ? { name: row.mediator_name, phone: seePhones ? row.mediator_phone : undefined } : null,
      myRole: a.kind,
      myExpertStatus: a.expertStatus ?? null,
      myPartyId: a.kind === "owner" && ownerParty ? ownerParty.id : null,
      canClose: a.kind === "owner" && row.status === "active",
      jointsCompleted: jointsDone,
      parties: parties.rows.map((p) => ({ id: p.id, ordinal: p.ordinal, name: p.name, relation: p.relation, language: p.language, religion: p.religion, isOwner: p.is_owner, phone: seePhones ? p.phone : undefined })),
      experts: experts.rows.map((e) => ({ id: e.expert_id, kind: e.kind, name: e.name, religion: e.religion, ratePaise: e.rate_paise, isFree: e.is_free, status: e.status })),
      sittings: sittings.rows.map((s) => ({
        id: s.id,
        seq: s.seq,
        kind: s.kind,
        label: s.label,
        partyIds: s.party_ids,
        expertIds: s.expert_ids,
        minutes: s.minutes,
        billable: s.billable,
        status: s.status,
        scheduledAt: s.scheduled_at,
        wasPaid: s.was_paid,
        actualMinutes: s.actual_minutes,
        noJoin: s.no_join,
        iAmIn: s.expert_ids.includes(viewerId) || (ownerParty ? s.party_ids.includes(ownerParty.id) && a.kind === "owner" : false),
        options: options.rows.filter((o) => o.sitting_id === s.id).map((o) => ({ id: o.id, startsAt: o.starts_at, pickedBy: o.picked_by })),
      })),
    };
  }

  // ---- intake
  app.post<{ Body: ScreeningAnswers }>(
    "/cases/screening",
    { schema: { body: screeningSchema } },
    async (req) => {
      requireCaller(req, ["user"]);
      return screen(req.body);
    },
  );

  app.post<{ Body: { contentType: string } }>(
    "/cases/voice-note-url",
    { schema: { body: { type: "object", required: ["contentType"], properties: { contentType: { type: "string", enum: ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg"] } } } } },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const ext = req.body.contentType.split("/")[1];
      const key = `voice-notes/${c.id}/${crypto.randomUUID()}.${ext}`;
      return { key, uploadUrl: await uploadUrl(UPLOADS, key, req.body.contentType) };
    },
  );

  app.post<{ Body: CreateCaseBody }>("/cases", { schema: { body: createCaseSchema } }, async (req, reply) => {
    const c = requireCaller(req, ["user"]);
    const b = req.body;
    const verdict = screen(b.screening);
    if (!verdict.ok) throw new HttpError(422, "screening_blocked", verdict.reason);
    if (!SUBTYPES[b.category]?.includes(b.subType)) throw new HttpError(400, "invalid_sub_type");
    if (b.parties.length < 2 || b.parties.length > MAX_PARTIES) throw new HttpError(400, "invalid_parties", `A case needs 2 to ${MAX_PARTIES} people`);
    if (b.voiceNoteKey && !b.voiceNoteKey.startsWith(`voice-notes/${c.id}/`)) throw new HttpError(400, "invalid_voice_note");
    const scholarIds = b.wantsScholar ? b.scholarIds : [];
    if (b.wantsScholar && (scholarIds.length < 1 || scholarIds.length > 2)) throw new HttpError(400, "scholar_required", "Choose one scholar, or two when the family follows different faiths");
    // the panel is the family's choice: a psychologist, a scholar, or both, but never nobody
    const psychologistId = b.psychologistId ?? null;
    if (!psychologistId && scholarIds.length === 0) throw new HttpError(400, "expert_required", "Choose at least one expert: a psychologist, a scholar, or both");
    // the case runs in the language the person registering it uses the app in
    const caseLang = siteLang(b.preferredLanguage);

    const people = await users([c.id, ...(psychologistId ? [psychologistId] : []), ...scholarIds]);
    const owner = people.get(c.id);
    if (!owner?.name) throw new HttpError(409, "profile_incomplete", "Finish your profile first");
    const parties = b.parties.map((p, i) => ({ ...p, phone: b.ownerIsParty && i === 0 ? owner.phone : p.phone.replace(/[^\d]/g, "").slice(-10) }));
    if (parties.some((p) => !/^[6-9]\d{9}$/.test(p.phone))) throw new HttpError(400, "invalid_phone", "Every person needs a valid 10 digit mobile number");
    if (new Set(parties.map((p) => p.phone)).size !== parties.length) throw new HttpError(400, "duplicate_phone", "Each person needs a different phone number");
    const mediator = b.mediator?.name?.trim() && b.mediator.phone ? { name: b.mediator.name.trim(), phone: b.mediator.phone.replace(/[^\d]/g, "").slice(-10) } : null;
    if (mediator) {
      const problem = mediatorProblem(mediator.phone, parties.map((p) => p.phone));
      if (problem) throw new HttpError(400, "invalid_mediator", problem);
    }

    const psych = psychologistId ? people.get(psychologistId) : null;
    if (psychologistId && (!psych || psych.role !== "psychologist" || psych.verification !== "approved" || psych.status !== "active")) throw new HttpError(400, "invalid_psychologist");
    const scholars = scholarIds.map((id) => people.get(id));
    for (const s of scholars) {
      if (!s || s.role !== "scholar" || s.verification !== "approved" || s.status !== "active") throw new HttpError(400, "invalid_scholar");
      if (!SCHOLAR_RELIGIONS.includes(s.religion ?? "")) throw new HttpError(400, "invalid_scholar");
    }
    if (scholars.length === 2 && scholars[0]!.religion === scholars[1]!.religion) throw new HttpError(400, "same_faith_scholars", "Two scholars are only for people of different faiths");

    const newId = crypto.randomUUID();
    // if our team took this person's story on a call, the notes and recording come along
    const intakeId = await callbacks.intakeFor(owner.phone);
    const displayName = caseName(parties.map((p) => p.name), newId);
    const insertCase = () => inTx(db, async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO cases (id, code, display_name, owner_id, owner_is_party, category, sub_type, title, description, voice_note_key, since_text, hoped_outcome, preferred_language,
           wants_scholar, share_recordings, screening, terms_version, consent_at, mediator_name, mediator_phone)
         VALUES ($15,$16,$17,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now(), $18, $19) RETURNING id`,
        [c.id, b.ownerIsParty, b.category, b.subType, b.title.trim(), b.description.trim(), b.voiceNoteKey ?? null, b.sinceText ?? "", b.hopedOutcome ?? "", caseLang, b.wantsScholar, b.shareRecordings, JSON.stringify(b.screening), TERMS_VERSION, newId, caseCode(), displayName, mediator?.name ?? null, mediator?.phone ?? null],
      );
      const id = rows[0].id;
      if (intakeId) {
        await tx.query("UPDATE cases SET intake_callback_id = $2 WHERE id = $1", [id, intakeId]);
        await tx.query("UPDATE callbacks SET case_id = $1 WHERE id = $2", [id, intakeId]);
      }
      for (const [i, p] of parties.entries()) {
        await tx.query("INSERT INTO case_parties (case_id, ordinal, name, relation, phone, language, religion, is_owner) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
          id, i + 1, p.name.trim(), p.relation.trim(), p.phone, caseLang, p.religion ?? null, b.ownerIsParty && i === 0,
        ]);
      }
      for (const e of [...(psych ? [psych] : []), ...scholars] as UserRow[]) {
        await tx.query("INSERT INTO case_experts (case_id, expert_id, kind, religion, name, rate_paise) VALUES ($1,$2,$3,$4,$5,$6)", [id, e.id, e.role, e.role === "scholar" ? e.religion : null, e.name ?? "Expert", e.rate_paise ?? 100]);
      }
      return id as string;
    });
    // a code clash is about one in a billion; try a fresh code a few times
    let caseId = "";
    for (let attempt = 0; !caseId; attempt++) {
      try {
        caseId = await insertCase();
      } catch (err) {
        if ((err as { code?: string; constraint?: string }).constraint !== "cases_code_idx" || attempt >= 4) throw err;
      }
    }
    await systemMessage(caseId, "Case registered. Your panel has been invited and usually replies within a day.");
    const invited = [...(psych ? [psych] : []), ...scholars] as UserRow[];
    await Promise.all([
      notify(req, invited.map((e) => e.id), "case_invite", "New case invitation", `${displayName}: please read and accept or decline.`, `/expert/cases/${caseId}`),
      ...invited.map((e) => sms(req, e.phone, "case_invite", "Patch Up: you have a new case invitation. Open the app to read it and accept or decline.")),
    ]);
    reply.code(201);
    return { id: caseId, code: (await db.query("SELECT code FROM cases WHERE id = $1", [caseId])).rows[0].code, displayName };
  });

  app.get("/cases", async (req) => {
    const c = requireCaller(req);
    const { rows } =
      c.role === "user"
        ? await db.query(
            `SELECT c.id, c.code, c.display_name, c.title, c.category, c.status, c.outcome, c.created_at, c.deadline_at,
               (SELECT min(scheduled_at) FROM sittings s WHERE s.case_id = c.id AND s.status IN ('scheduled','paid') AND s.scheduled_at > now() - interval '2 hours') AS next_at,
               (SELECT count(*)::int FROM sittings s WHERE s.case_id = c.id AND s.status = 'completed') AS done,
               (SELECT count(*)::int FROM sittings s WHERE s.case_id = c.id) AS total
             FROM cases c WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`,
            [c.id],
          )
        : await db.query(
            `SELECT c.id, c.code, c.display_name, c.title, c.category, c.status, c.outcome, c.created_at, c.deadline_at, e.status AS my_status, e.is_free,
               (SELECT min(scheduled_at) FROM sittings s WHERE s.case_id = c.id AND $1 = ANY(s.expert_ids) AND s.status IN ('scheduled','paid') AND s.scheduled_at > now() - interval '2 hours') AS next_at,
               (SELECT count(*)::int FROM sittings s JOIN slot_options o ON o.sitting_id = s.id WHERE s.case_id = c.id AND s.status = 'proposing' AND $1 = ANY(s.expert_ids)
                  AND NOT EXISTS (SELECT 1 FROM slot_picks p JOIN slot_options o2 ON o2.id = p.option_id WHERE o2.sitting_id = s.id AND p.expert_id = $1)) AS needs_pick
             FROM case_experts e JOIN cases c ON c.id = e.case_id
             WHERE e.expert_id = $1 AND e.status IN ('invited','accepted') ORDER BY c.created_at DESC LIMIT 50`,
            [c.id],
          );
    return { cases: rows };
  });

  app.get<{ Params: { id: string } }>("/cases/:id", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req);
    const { row, access: a } = await access(req.params.id, c);
    return { case: await caseView(row, a, c.id) };
  });

  // ---- panel
  app.post<{ Params: { id: string }; Body: { accept: boolean } }>(
    "/cases/:id/respond",
    { schema: { params: idParams, body: { type: "object", required: ["accept"], properties: { accept: { type: "boolean" } } } } },
    async (req) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind !== "expert" || a.expertStatus !== "invited" || row.status !== "awaiting_panel") throw new HttpError(409, "not_invited");
      if (req.body.accept) {
        const r = await internalCall<{ free: boolean }>(svc.identity, "/internal/experts/case-taken", { body: { expertId: c.id, caseId: row.id, category: row.category } });
        await db.query("UPDATE case_experts SET status = 'accepted', is_free = $3, responded_at = now() WHERE case_id = $1 AND expert_id = $2", [row.id, c.id, r.free]);
      } else {
        await db.query("UPDATE case_experts SET status = 'declined', responded_at = now() WHERE case_id = $1 AND expert_id = $2", [row.id, c.id]);
        const e = await db.query("SELECT name, kind FROM case_experts WHERE case_id = $1 AND expert_id = $2", [row.id, c.id]);
        await systemMessage(row.id, `${e.rows[0].name} can't take this case. Please choose another ${e.rows[0].kind}.`);
        await notify(req, [row.owner_id], "expert_declined", msg(row.preferred_language, "n_declined_t"), msg(row.preferred_language, "n_declined_b", { name: e.rows[0].name }), `/app/cases/${row.id}`);
      }
      await maybeActivate(req, row.id);
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string }; Body: { oldExpertId: string; newExpertId: string } }>(
    "/cases/:id/replace-expert",
    { schema: { params: idParams, body: { type: "object", required: ["oldExpertId", "newExpertId"], properties: { oldExpertId: { type: "string", format: "uuid" }, newExpertId: { type: "string", format: "uuid" } } } } },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind !== "owner" || row.status !== "awaiting_panel") throw new HttpError(409, "cannot_replace");
      const old = await db.query("SELECT * FROM case_experts WHERE case_id = $1 AND expert_id = $2 AND status = 'declined'", [row.id, req.body.oldExpertId]);
      if (!old.rows[0]) throw new HttpError(409, "only_declined_can_be_replaced");
      const dupe = await db.query("SELECT 1 FROM case_experts WHERE case_id = $1 AND expert_id = $2", [row.id, req.body.newExpertId]);
      if (dupe.rows[0]) throw new HttpError(409, "already_invited", "This expert was already invited to this case");
      const n = (await users([req.body.newExpertId])).get(req.body.newExpertId);
      if (!n || n.role !== old.rows[0].kind || n.verification !== "approved" || n.status !== "active") throw new HttpError(400, "invalid_expert");
      await inTx(db, async (tx) => {
        await tx.query("UPDATE case_experts SET status = 'replaced' WHERE case_id = $1 AND expert_id = $2", [row.id, req.body.oldExpertId]);
        await tx.query("INSERT INTO case_experts (case_id, expert_id, kind, religion, name, rate_paise) VALUES ($1,$2,$3,$4,$5,$6)", [row.id, n.id, n.role, n.role === "scholar" ? n.religion : null, n.name ?? "Expert", n.rate_paise ?? 100]);
      });
      await notify(req, [n.id], "case_invite", "New case invitation", `${row.display_name}: please read and accept or decline.`, `/expert/cases/${row.id}`);
      await sms(req, n.phone, "case_invite", "Patch Up: you have a new case invitation. Open the app to read it and accept or decline.");
      return { ok: true };
    },
  );

  // when every current expert has accepted: build the plan, start the 30-day clock, tell the parties
  async function maybeActivate(req: FastifyRequest, caseId: string) {
    const activated = await inTx(db, async (tx) => {
      const cs = await tx.query("SELECT * FROM cases WHERE id = $1 FOR UPDATE", [caseId]);
      if (cs.rows[0].status !== "awaiting_panel") return null;
      const ex = await tx.query("SELECT * FROM case_experts WHERE case_id = $1 AND status IN ('invited','accepted','declined')", [caseId]);
      if (!ex.rows.length || ex.rows.some((e) => e.status !== "accepted")) return null;
      const parties = await tx.query("SELECT id, religion, name FROM case_parties WHERE case_id = $1 ORDER BY ordinal", [caseId]);
      const psych = ex.rows.find((e) => e.kind === "psychologist");
      const scholars = ex.rows.filter((e) => e.kind === "scholar").map((e) => ({ id: e.expert_id, religion: e.religion, name: e.name }));
      const plan = buildPlan(parties.rows, psych ? { id: psych.expert_id, name: psych.name } : null, scholars);
      for (const s of plan) {
        await tx.query("INSERT INTO sittings (case_id, seq, kind, label, party_ids, expert_ids, minutes, billable) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [caseId, s.seq, s.kind, s.label, s.partyIds, s.expertIds, s.minutes, s.billable]);
      }
      await tx.query(`UPDATE cases SET status = 'active', activated_at = now(), deadline_at = now() + interval '${CASE_DAYS} days' WHERE id = $1`, [caseId]);
      return cs.rows[0];
    });
    if (!activated) return;
    await systemMessage(caseId, "Your panel is ready. Propose times for the first sitting below. All sittings happen within 30 days.");
    const [parties, owner] = await Promise.all([db.query("SELECT * FROM case_parties WHERE case_id = $1 ORDER BY ordinal", [caseId]), users([activated.owner_id])]);
    const ownerName = owner.get(activated.owner_id)?.name ?? "A family member";
    const lang = activated.preferred_language;
    await notify(req, [activated.owner_id], "case_active", msg(lang, "n_active_t"), msg(lang, "n_active_b"), `/app/cases/${caseId}`);
    for (const p of parties.rows.filter((x) => !x.is_owner)) {
      await sms(req, p.phone, "case_active", msg(lang, "invite_party", { owner: ownerName, link: `${PUBLIC_URL}/p/${partyToken(p.id)}` }));
    }
    if (activated.mediator_phone) await panel.welcomeMediator(req, activated, activated.mediator_name, activated.mediator_phone);
  }

  app.post<{ Params: { id: string } }>("/cases/:id/cancel", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req, ["user"]);
    const { row, access: a } = await access(req.params.id, c);
    if (a.kind !== "owner" || row.status !== "awaiting_panel") throw new HttpError(409, "cannot_cancel", "Only a case that has not started can be cancelled");
    await db.query("UPDATE cases SET status = 'cancelled', outcome = 'cancelled', closed_at = now() WHERE id = $1", [row.id]);
    return { ok: true };
  });

  // ---- scheduling
  const sittingOf = async (caseId: string, sid: string) => {
    const { rows } = await db.query("SELECT * FROM sittings WHERE id = $1 AND case_id = $2", [sid, caseId]);
    if (!rows[0]) throw new HttpError(404, "sitting_not_found");
    return rows[0];
  };

  app.post<{ Params: { id: string; sid: string }; Body: { times: string[] } }>(
    "/cases/:id/sittings/:sid/options",
    { schema: { params: sidParams, body: { type: "object", required: ["times"], properties: { times: { type: "array", minItems: 1, maxItems: 5, items: { type: "string", format: "date-time" } } } } } },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind !== "owner" || row.status !== "active") throw new HttpError(409, "case_not_active");
      const s = await sittingOf(row.id, req.params.sid);
      if (!["planned", "proposing"].includes(s.status)) throw new HttpError(409, "already_scheduled");
      const times = req.body.times.map((t) => new Date(t));
      const err = validateOptions(times, new Date(), new Date(row.deadline_at));
      if (err) throw new HttpError(400, "invalid_times", err);
      await inTx(db, async (tx) => {
        await tx.query("DELETE FROM slot_options WHERE sitting_id = $1", [s.id]);
        for (const t of times) await tx.query("INSERT INTO slot_options (sitting_id, starts_at) VALUES ($1, $2)", [s.id, t]);
        await tx.query("UPDATE sittings SET status = 'proposing' WHERE id = $1", [s.id]);
      });
      await notify(req, s.expert_ids, "pick_times", "Pick times that suit you", `${s.label}: the family proposed ${times.length} time(s).`, `/expert/cases/${row.id}`);
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string; sid: string }; Body: { optionIds: string[] } }>(
    "/cases/:id/sittings/:sid/picks",
    { schema: { params: sidParams, body: { type: "object", required: ["optionIds"], properties: { optionIds: { type: "array", maxItems: 5, items: { type: "string", format: "uuid" } } } } } },
    async (req) => {
      const c = requireCaller(req, ["psychologist", "scholar"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind !== "expert" || a.expertStatus !== "accepted" || row.status !== "active") throw new HttpError(409, "not_on_panel");
      const s = await sittingOf(row.id, req.params.sid);
      if (!s.expert_ids.includes(c.id)) throw new HttpError(403, "not_in_sitting");
      if (s.status !== "proposing") throw new HttpError(409, "not_proposing");
      await inTx(db, async (tx) => {
        await tx.query("DELETE FROM slot_picks WHERE expert_id = $1 AND option_id IN (SELECT id FROM slot_options WHERE sitting_id = $2)", [c.id, s.id]);
        // only options that belong to this sitting are kept
        await tx.query("INSERT INTO slot_picks (option_id, expert_id) SELECT id, $2 FROM slot_options WHERE sitting_id = $3 AND id = ANY($1::uuid[])", [req.body.optionIds, c.id, s.id]);
      });
      await notify(req, [row.owner_id], "times_picked", msg(row.preferred_language, "n_picked_t"), msg(row.preferred_language, "n_picked_b", { label: s.label }), `/app/cases/${row.id}`);
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string; sid: string }; Body: { optionId: string } }>(
    "/cases/:id/sittings/:sid/confirm",
    { schema: { params: sidParams, body: { type: "object", required: ["optionId"], properties: { optionId: { type: "string", format: "uuid" } } } } },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind !== "owner" || row.status !== "active") throw new HttpError(409, "case_not_active");
      const s = await sittingOf(row.id, req.params.sid);
      if (s.status !== "proposing") throw new HttpError(409, "not_proposing");
      const o = await db.query("SELECT o.starts_at, COALESCE(array_agg(p.expert_id) FILTER (WHERE p.expert_id IS NOT NULL), '{}') AS picked FROM slot_options o LEFT JOIN slot_picks p ON p.option_id = o.id WHERE o.id = $1 AND o.sitting_id = $2 GROUP BY o.id", [req.body.optionId, s.id]);
      if (!o.rows[0]) throw new HttpError(404, "option_not_found");
      if (!confirmable(s.expert_ids, o.rows[0].picked)) throw new HttpError(409, "not_all_experts_picked", "Wait until every expert in this sitting has picked this time");
      const at: Date = o.rows[0].starts_at;
      if (at.getTime() < Date.now()) throw new HttpError(409, "time_passed", "That time has passed. Propose new times.");
      // unbilled huddles need no payment, so they are ready as soon as the time is set
      // a sitting that was paid before it was moved stays paid
      const next = s.billable && !s.was_paid ? "scheduled" : "paid";
      await db.query("UPDATE sittings SET status = $2, scheduled_at = $3 WHERE id = $1", [s.id, next, at]);
      // v7: money a relative paid ahead (or a gift) pays for the sitting the moment it is booked
      let status = next;
      let paidFrom: string | null = null;
      if (next === "scheduled") {
        const r = await internalCall<{ paid: boolean; from?: string }>(svc.payment, `/internal/sittings/${s.id}/auto-pay`, { body: {} }).catch((e) => {
          req.log.warn({ err: e.message }, "auto-pay failed");
          return { paid: false, from: undefined };
        });
        if (r.paid) [status, paidFrom] = ["paid", r.from ?? "someone"];
      }
      const payNote = paidFrom ? ` Paid from what ${paidFrom} paid ahead.` : status === "scheduled" ? " Pay for it before it starts to open the room." : "";
      await systemMessage(row.id, `${s.label} is set for ${ist(at)} (IST).${payNote}`);
      const parties = await db.query("SELECT * FROM case_parties WHERE id = ANY($1::uuid[])", [s.party_ids]);
      for (const p of parties.rows) {
        const link = p.is_owner ? `${PUBLIC_URL}/app/cases/${row.id}` : `${PUBLIC_URL}/p/${partyToken(p.id)}`;
        await sms(req, p.phone, "sitting_scheduled", msg(row.preferred_language, "sitting_scheduled", { case: row.display_name, label: s.label, when: when(at, row.preferred_language), link }));
      }
      await notify(req, s.expert_ids, "sitting_scheduled", "Sitting confirmed", `${s.label} on ${ist(at)} IST`, `/expert/cases/${row.id}`);
      if (row.mediator_phone && (MEDIATOR_SITTING_KINDS as readonly string[]).includes(s.kind)) {
        await sms(req, row.mediator_phone, "sitting_scheduled", msg(row.preferred_language, "mediator_sitting", { case: row.display_name, label: s.label, when: when(at, row.preferred_language), link: panel.mediatorLink(row.id, row.mediator_phone) }));
      }
      return { ok: true, status };
    },
  );

  // ---- sittings
  async function joinTicket(caseRow: Record<string, any>, s: Record<string, any>, identity: string, name: string, kind: string) {
    if (caseRow.status !== "active") throw new HttpError(409, "case_not_active");
    if (s.status !== "paid") throw new HttpError(409, s.status === "scheduled" ? "not_paid" : "not_ready", s.status === "scheduled" ? "This sitting is not paid yet" : "This sitting is not open");
    if (!joinWindowOpen(new Date(s.scheduled_at), s.minutes, new Date())) throw new HttpError(409, "outside_window", "The room opens 15 minutes before the start time");
    return internalCall(svc.meeting, "/internal/rooms/join", {
      body: { sittingId: s.id, caseId: caseRow.id, identity, name, kind, plannedMinutes: s.minutes, expectedExperts: s.expert_ids, expectedParties: s.party_ids, label: s.label },
    });
  }

  app.post<{ Params: { id: string; sid: string } }>("/cases/:id/sittings/:sid/join", { schema: { params: sidParams } }, async (req) => {
    const c = requireCaller(req, ["user", "psychologist", "scholar"]);
    const { row, access: a } = await access(req.params.id, c);
    const s = await sittingOf(row.id, req.params.sid);
    if (a.kind === "expert") {
      if (!s.expert_ids.includes(c.id)) throw new HttpError(403, "not_in_sitting");
      const e = await db.query("SELECT name FROM case_experts WHERE case_id = $1 AND expert_id = $2", [row.id, c.id]);
      return joinTicket(row, s, `expert:${c.id}`, e.rows[0].name, "expert");
    }
    const p = await db.query("SELECT * FROM case_parties WHERE case_id = $1 AND is_owner", [row.id]);
    if (a.kind !== "owner" || !p.rows[0] || !s.party_ids.includes(p.rows[0].id)) throw new HttpError(403, "not_in_sitting");
    return joinTicket(row, s, `party:${p.rows[0].id}`, p.rows[0].name, "party");
  });

  app.post<{ Params: { id: string; sid: string } }>("/cases/:id/sittings/:sid/end", { schema: { params: sidParams } }, async (req) => {
    const c = requireCaller(req, ["psychologist", "scholar"]);
    const { row } = await access(req.params.id, c);
    const s = await sittingOf(row.id, req.params.sid);
    if (!s.expert_ids.includes(c.id)) throw new HttpError(403, "not_in_sitting");
    if (s.status !== "paid") throw new HttpError(409, "not_open");
    await internalCall(svc.meeting, "/internal/rooms/end", { body: { sittingId: s.id } });
    return { ok: true };
  });

  // ---- chat
  app.get<{ Params: { id: string }; Querystring: { after?: string } }>("/cases/:id/messages", { schema: { params: idParams } }, async (req) => {
    const c = requireCaller(req);
    const { access: a } = await access(req.params.id, c);
    if (a.kind === "expert" && a.expertStatus !== "accepted") throw new HttpError(403, "accept_first");
    const after = Number(req.query.after ?? 0) || 0;
    const { rows } = await db.query("SELECT id, sender_id, sender_kind, sender_name, body, created_at FROM messages WHERE case_id = $1 AND id > $2 ORDER BY id LIMIT 200", [req.params.id, after]);
    return { messages: rows };
  });

  app.post<{ Params: { id: string }; Body: { body: string } }>(
    "/cases/:id/messages",
    { schema: { params: idParams, body: { type: "object", required: ["body"], properties: { body: { type: "string", minLength: 1, maxLength: 2000 } } } } },
    async (req) => {
      const c = requireCaller(req, ["user", "psychologist", "scholar"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind === "expert" && a.expertStatus !== "accepted") throw new HttpError(403, "accept_first");
      if (["closed", "cancelled"].includes(row.status)) throw new HttpError(409, "case_closed");
      const name = a.kind === "owner" ? ((await users([c.id])).get(c.id)?.name ?? "User") : (await db.query("SELECT name FROM case_experts WHERE case_id = $1 AND expert_id = $2", [row.id, c.id])).rows[0].name;
      const { rows } = await db.query("INSERT INTO messages (case_id, sender_id, sender_kind, sender_name, body) VALUES ($1,$2,$3,$4,$5) RETURNING id, sender_id, sender_kind, sender_name, body, created_at", [
        row.id, c.id, c.role, name, req.body.body.trim(),
      ]);
      return { message: rows[0] };
    },
  );

  // ---- close
  app.post<{ Params: { id: string }; Body: { outcome: "resolved" | "partly" | "unresolved" | "party_no_show"; note?: string } }>(
    "/cases/:id/close",
    { schema: { params: idParams, body: { type: "object", required: ["outcome"], properties: { outcome: { type: "string", enum: ["resolved", "partly", "unresolved", "party_no_show"] }, note: { type: "string", maxLength: 1000 } } } } },
    async (req) => {
      const c = requireCaller(req, ["user"]);
      const { row, access: a } = await access(req.params.id, c);
      if (a.kind !== "owner" || row.status !== "active") throw new HttpError(409, "case_not_active");
      const done = await db.query("SELECT count(*) FILTER (WHERE kind = 'joint' AND status = 'completed')::int AS joints FROM sittings WHERE case_id = $1", [row.id]);
      // early close is allowed once a joint session has happened; "party did not join" any time
      if (req.body.outcome !== "party_no_show" && done.rows[0].joints < 1) throw new HttpError(409, "too_early", "You can close the case after the first family sitting");
      const live = await db.query("SELECT 1 FROM sittings WHERE case_id = $1 AND status = 'paid' AND scheduled_at <= now() AND scheduled_at + (minutes || ' minutes')::interval > now()", [row.id]);
      if (live.rows[0]) throw new HttpError(409, "sitting_in_progress", "Wait until the current sitting ends");
      await inTx(db, async (tx) => {
        await tx.query("UPDATE sittings SET status = 'cancelled' WHERE case_id = $1 AND status IN ('planned','proposing','scheduled','paid')", [row.id]);
        await tx.query("UPDATE cases SET status = 'closed', outcome = $2, closing_note = $3, closed_at = now() WHERE id = $1", [row.id, req.body.outcome, req.body.note?.trim() ?? null]);
      });
      const experts = await db.query("SELECT expert_id, no_shows FROM case_experts WHERE case_id = $1 AND status = 'accepted'", [row.id]);
      await internalCall(svc.payment, "/internal/cases/close", { body: { caseId: row.id } });
      await internalCall(svc.identity, "/internal/experts/case-closed", { body: { caseId: row.id, outcome: req.body.outcome, experts: experts.rows.map((e) => ({ id: e.expert_id, noShows: e.no_shows })) } });
      await systemMessage(row.id, "The case is closed. Any unused amount has been refunded.");
      await notify(req, experts.rows.map((e) => e.expert_id), "case_closed", "Case closed", `${row.display_name} was closed by the family.`, `/expert/cases/${row.id}`);
      return { ok: true };
    },
  );

  // ---- party links (no account)
  async function partyContext(token: string) {
    const partyId = partyFromToken(token);
    if (!partyId) throw new HttpError(404, "invalid_link");
    const p = await db.query("SELECT * FROM case_parties WHERE id = $1", [partyId]);
    if (!p.rows[0]) throw new HttpError(404, "invalid_link");
    const cs = await db.query("SELECT * FROM cases WHERE id = $1", [p.rows[0].case_id]);
    if (partyLinkExpired(cs.rows[0].closed_at, new Date())) throw new HttpError(410, "link_expired", "This case is closed and the link has expired");
    return { party: p.rows[0], row: cs.rows[0] };
  }

  app.get<{ Params: { token: string } }>("/public/party/:token", async (req) => {
    const { party, row } = await partyContext(req.params.token);
    const [parties, experts, sittings, owner] = await Promise.all([
      db.query("SELECT id, name, relation FROM case_parties WHERE case_id = $1 ORDER BY ordinal", [row.id]),
      db.query("SELECT expert_id, kind, name, religion FROM case_experts WHERE case_id = $1 AND status = 'accepted'", [row.id]),
      db.query("SELECT id, seq, kind, label, minutes, status, scheduled_at FROM sittings WHERE case_id = $1 AND $2 = ANY(party_ids) ORDER BY seq", [row.id, party.id]),
      users([row.owner_id]),
    ]);
    return {
      party: { id: party.id, name: party.name, relation: party.relation },
      case: { code: row.code, displayName: row.display_name, title: row.title, category: row.category, subType: row.sub_type, description: row.description, status: row.status, deadlineAt: row.deadline_at, language: row.preferred_language, registeredBy: owner.get(row.owner_id)?.name ?? "A family member" },
      parties: parties.rows,
      experts: experts.rows.map((e) => ({ kind: e.kind, name: e.name, religion: e.religion })),
      sittings: sittings.rows.map((s) => ({ id: s.id, seq: s.seq, kind: s.kind, label: s.label, minutes: s.minutes, status: s.status, scheduledAt: s.scheduled_at })),
    };
  });

  app.post<{ Params: { token: string; sid: string } }>("/public/party/:token/sittings/:sid/join", async (req) => {
    const { party, row } = await partyContext(req.params.token);
    const s = await sittingOf(row.id, req.params.sid);
    if (!s.party_ids.includes(party.id)) throw new HttpError(403, "not_in_sitting");
    return joinTicket(row, s, `party:${party.id}`, party.name, "party");
  });

  // WhatsApp next to SMS for a family member; their SMS link proves the phone is theirs
  app.get<{ Params: { token: string } }>("/public/party/:token/whatsapp", async (req) => {
    const { party } = await partyContext(req.params.token);
    return internalCall<{ on: boolean }>(svc.notify, "/internal/whatsapp", { body: { phone: party.phone } });
  });
  app.put<{ Params: { token: string }; Body: { on: boolean } }>(
    "/public/party/:token/whatsapp",
    { schema: { body: { type: "object", required: ["on"], properties: { on: { type: "boolean" } } } } },
    async (req) => {
      const { party } = await partyContext(req.params.token);
      return internalCall<{ on: boolean }>(svc.notify, "/internal/whatsapp", { body: { phone: party.phone, on: req.body.on } });
    },
  );

  // ---- admin
  app.get<{ Querystring: { status?: string } }>("/admin/cases", async (req) => {
    requireAdmin(req);
    const args: unknown[] = [];
    const where = req.query.status ? `WHERE c.status = $${args.push(req.query.status)}` : "";
    const { rows } = await db.query(
      `SELECT c.id, c.code, c.display_name, c.title, c.category, c.status, c.outcome, c.created_at, c.deadline_at, c.owner_id,
         (SELECT count(*)::int FROM sittings s WHERE s.case_id = c.id AND s.status = 'completed') AS done,
         (SELECT count(*)::int FROM sittings s WHERE s.case_id = c.id) AS total,
         (SELECT string_agg(name, ', ') FROM case_experts e WHERE e.case_id = c.id AND e.status IN ('invited','accepted')) AS panel
       FROM cases c ${where} ORDER BY c.created_at DESC LIMIT 200`,
      args,
    );
    return { cases: rows };
  });

  // ---- internal
  app.get<{ Params: { id: string } }>("/internal/sittings/:id/quote", async (req) => {
    requireInternal(req);
    const s = await db.query("SELECT s.*, c.owner_id, c.status AS case_status, c.title, c.display_name, c.preferred_language FROM sittings s JOIN cases c ON c.id = s.case_id WHERE s.id = $1", [req.params.id]);
    if (!s.rows[0]) throw new HttpError(404, "sitting_not_found");
    const ex = await db.query("SELECT expert_id, name, rate_paise, is_free FROM case_experts WHERE case_id = $1 AND expert_id = ANY($2::uuid[])", [s.rows[0].case_id, s.rows[0].expert_ids]);
    const r = s.rows[0];
    return {
      sittingId: r.id,
      caseId: r.case_id,
      ownerId: r.owner_id,
      // v7: gift credit belongs to a phone number, and payers see the case by its name
      ownerPhone: (await users([r.owner_id])).get(r.owner_id)?.phone ?? null,
      caseName: r.display_name,
      caseLanguage: r.preferred_language,
      caseStatus: r.case_status,
      status: r.status,
      label: r.label,
      minutes: r.minutes,
      billable: r.billable,
      // a free-case expert is priced at zero for the whole case
      experts: ex.rows.map((e) => ({ id: e.expert_id, name: e.name, ratePaise: e.is_free ? 0 : e.rate_paise, isFree: e.is_free })),
    };
  });

  // v7: what a sponsor sees on their pay link: the case's name, who asked, and each sitting with its
  // frozen rates. Never the story, the chat or anyone's notes
  app.get<{ Params: { id: string } }>("/internal/cases/:id/pay-view", async (req) => {
    requireInternal(req);
    const c = (await db.query("SELECT id, owner_id, display_name, status, preferred_language FROM cases WHERE id = $1", [req.params.id])).rows[0];
    if (!c) throw new HttpError(404, "case_not_found");
    const [sittings, experts, owner] = await Promise.all([
      db.query("SELECT id, seq, kind, label, minutes, status, billable, scheduled_at, expert_ids FROM sittings WHERE case_id = $1 ORDER BY seq", [c.id]),
      db.query("SELECT expert_id, name, kind, rate_paise, is_free FROM case_experts WHERE case_id = $1 AND status = 'accepted'", [c.id]),
      users([c.owner_id]),
    ]);
    const rate = new Map(experts.rows.map((e) => [e.expert_id, { id: e.expert_id, name: e.name, ratePaise: e.is_free ? 0 : e.rate_paise, isFree: e.is_free }]));
    return {
      caseId: c.id, ownerId: c.owner_id, ownerName: owner.get(c.owner_id)?.name ?? null, ownerPhone: owner.get(c.owner_id)?.phone ?? null,
      caseName: c.display_name, caseStatus: c.status, caseLanguage: c.preferred_language,
      panel: experts.rows.map((e) => ({ name: e.name, kind: e.kind })),
      sittings: sittings.rows.map((s) => ({ id: s.id, seq: s.seq, kind: s.kind, label: s.label, minutes: s.minutes, status: s.status, billable: s.billable, scheduledAt: s.scheduled_at, experts: s.expert_ids.map((id: string) => rate.get(id)).filter(Boolean) })),
    };
  });

  app.post<{ Params: { id: string } }>("/internal/sittings/:id/paid", async (req) => {
    requireInternal(req);
    const { rows } = await db.query("UPDATE sittings SET status = 'paid' WHERE id = $1 AND status = 'scheduled' RETURNING case_id, label", [req.params.id]);
    if (rows[0]) await systemMessage(rows[0].case_id, `${rows[0].label} is paid. The room opens 15 minutes before the start.`);
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { billableMinutes: number; expertsPresent: string[]; partiesPresent: string[] } }>("/internal/sittings/:id/complete", async (req) => {
    requireInternal(req);
    const { billableMinutes, expertsPresent, partiesPresent } = req.body;
    const result = await inTx(db, async (tx) => {
      const s = await tx.query("SELECT * FROM sittings WHERE id = $1 FOR UPDATE", [req.params.id]);
      const row = s.rows[0];
      // only a paid (open) sitting completes; a repeat webhook is a no-op
      if (!row || row.status !== "paid") return null;
      const present = new Set(expertsPresent);
      const absent: string[] = row.expert_ids.filter((e: string) => !present.has(e));
      const noExperts = absent.length === row.expert_ids.length;
      const partyMissing = row.party_ids.some((p: string) => !partiesPresent.includes(p));
      const noJoin = !noExperts && row.billable && partyMissing;
      const status = noExperts ? "missed" : "completed";
      const minutes = noExperts || noJoin ? 0 : Math.min(row.minutes, Math.max(0, Math.round(billableMinutes)));
      await tx.query("UPDATE sittings SET status = $2, actual_minutes = $3, no_join = $4, completed_at = now() WHERE id = $1", [row.id, status, minutes, noJoin]);
      if (absent.length) await tx.query("UPDATE case_experts SET no_shows = no_shows + 1 WHERE case_id = $1 AND expert_id = ANY($2::uuid[])", [row.case_id, absent]);
      return { row, status, minutes, noJoin, present: row.expert_ids.filter((e: string) => present.has(e)) };
    });
    if (!result) return { ok: true, ignored: true };
    const { row, status, minutes, noJoin, present } = result;
    if (row.billable) {
      await internalCall(svc.payment, "/internal/settle", { body: { sittingId: row.id, billableMinutes: minutes, expertsPresent: present, noJoin } });
    }
    const msg =
      status === "missed"
        ? `${row.label} did not happen because no expert joined. It is fully refunded and will be rescheduled.`
        : noJoin
          ? `${row.label} ended without everyone joining. 90% of its amount is refunded.`
          : `${row.label} is complete (${minutes} min).${row.billable && minutes < row.minutes ? ` ${row.minutes - minutes} unused minutes are refunded.` : ""}`;
    await systemMessage(row.case_id, msg);
    // a missed sitting goes back to planning so it can be rescheduled
    if (status === "missed") {
      await db.query(
        "INSERT INTO sittings (case_id, seq, kind, label, party_ids, expert_ids, minutes, billable) SELECT case_id, (SELECT max(seq) + 1 FROM sittings WHERE case_id = $2), kind, label || ' (rescheduled)', party_ids, expert_ids, minutes, billable FROM sittings WHERE id = $1",
        [row.id, row.case_id],
      );
    }
    return { ok: true };
  });

  registerTrust(app, { db, svc, publicUrl: PUBLIC_URL, linkSecret: process.env.INTERNAL_SERVICE_TOKEN ?? "", access, partyContext, sms, notify, systemMessage });
  registerStall(app, { db, svc, publicUrl: PUBLIC_URL, users, sms, notify, systemMessage });
  panel = registerPanelTools(app, { db, publicUrl: PUBLIC_URL, linkSecret: process.env.INTERNAL_SERVICE_TOKEN ?? "", access, partyContext, partyToken, joinTicket, users, sms, notify, systemMessage });
  registerScale(app, { db, svc, access });

  // "Resolved together": the experts someone has finished cases with, as numbers only. Public, like
  // testimonials: families see it on profiles while choosing a panel
  app.get<{ Params: { expertId: string } }>("/public/together/:expertId", { schema: { params: { type: "object", properties: { expertId: { type: "string", format: "uuid" } } } } }, async (req) => {
    const { rows } = await db.query(
      `SELECT o.expert_id AS id, max(o.name) AS name, max(o.kind) AS kind, count(*)::int AS cases,
         count(*) FILTER (WHERE c.outcome = ANY($3))::int AS mended
       FROM case_experts me
       JOIN case_experts o ON o.case_id = me.case_id AND o.expert_id <> me.expert_id AND o.status = 'accepted'
       JOIN cases c ON c.id = me.case_id
       WHERE me.expert_id = $1 AND me.status = 'accepted' AND c.status = 'closed' AND c.outcome = ANY($2)
       GROUP BY o.expert_id`,
      [req.params.expertId, TOGETHER_OUTCOMES, MENDED_OUTCOMES],
    );
    return { partners: rows as Partner[], top: topPartners(rows as Partner[]) };
  });

  return app;
}

const idParams = { type: "object", properties: { id: { type: "string", format: "uuid" } } };
const sidParams = { type: "object", properties: { id: { type: "string", format: "uuid" }, sid: { type: "string", format: "uuid" } } };
const screeningSchema = {
  type: "object",
  required: ["physicalHarm", "threatsOrFear", "dowryOrAbuse", "selfHarm", "courtOrPolice"],
  additionalProperties: false,
  properties: { physicalHarm: { type: "boolean" }, threatsOrFear: { type: "boolean" }, dowryOrAbuse: { type: "boolean" }, selfHarm: { type: "boolean" }, courtOrPolice: { type: "boolean" } },
};

interface CreateCaseBody {
  screening: ScreeningAnswers;
  ownerIsParty: boolean;
  category: string;
  subType: string;
  title: string;
  description: string;
  voiceNoteKey?: string;
  sinceText?: string;
  hopedOutcome?: string;
  preferredLanguage?: string;
  parties: { name: string; relation: string; phone: string; language?: string; religion?: string }[];
  wantsScholar: boolean;
  psychologistId?: string | null;
  scholarIds: string[];
  shareRecordings: boolean;
  acceptTerms: true;
  mediator?: { name: string; phone: string };
}

const createCaseSchema = {
  type: "object",
  required: ["screening", "ownerIsParty", "category", "subType", "title", "description", "parties", "wantsScholar", "scholarIds", "shareRecordings", "acceptTerms"],
  additionalProperties: false,
  properties: {
    screening: screeningSchema,
    ownerIsParty: { type: "boolean" },
    category: { type: "string", enum: CATEGORIES },
    subType: { type: "string", maxLength: 40 },
    title: { type: "string", minLength: 3, maxLength: 120 },
    description: { type: "string", minLength: 20, maxLength: 4000 },
    voiceNoteKey: { type: "string", maxLength: 200 },
    sinceText: { type: "string", maxLength: 100 },
    hopedOutcome: { type: "string", maxLength: 1000 },
    preferredLanguage: { type: "string", enum: LANGUAGES },
    parties: {
      type: "array",
      minItems: 2,
      maxItems: 4,
      items: {
        type: "object",
        required: ["name", "relation", "phone"],
        additionalProperties: false,
        properties: {
          name: { type: "string", minLength: 2, maxLength: 80 },
          relation: { type: "string", minLength: 2, maxLength: 60 },
          phone: { type: "string", maxLength: 20 },
          language: { type: "string", enum: LANGUAGES },
          religion: { type: "string", enum: ["islam", "hinduism", "christianity", "sikhism", "other", "none", "unsaid"] },
        },
      },
    },
    wantsScholar: { type: "boolean" },
    psychologistId: { type: ["string", "null"], format: "uuid" },
    scholarIds: { type: "array", maxItems: 2, uniqueItems: true, items: { type: "string", format: "uuid" } },
    shareRecordings: { type: "boolean" },
    acceptTerms: { const: true },
    mediator: { type: "object", additionalProperties: false, properties: { name: { type: "string", maxLength: 80 }, phone: { type: "string", maxLength: 20 } } },
  },
};
