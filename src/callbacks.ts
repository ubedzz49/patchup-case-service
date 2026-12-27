// v4 call requests: "Call me instead" (intake) and "Explain Patch Up first" (a free 10-minute call
// at a chosen slot). Public to request, an admin queue to work through, and the intake call's
// notes and recording follow the caller into the case they register
import { LANGUAGES } from "./domain/catalog.js";
import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { HttpError, requireAdmin } from "./http/auth.js";
import { downloadUrl, uploadUrl } from "./s3.js";
import { explainSlots, isValidSlot, MAX_OPEN_PER_PHONE, normalisePhone } from "./domain/callbacks.js";

export interface CallbackDeps {
  db: pg.Pool;
  uploads: string;
  sms: (req: FastifyRequest, phone: string, template: string, body: string) => Promise<unknown>;
}
const uuid = { type: "string", format: "uuid" };
const ist = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);

export function registerCallbacks(app: FastifyInstance, d: CallbackDeps) {
  const { db } = d;
  const booked = async () => (await db.query("SELECT slot_at FROM callbacks WHERE kind = 'explain' AND status <> 'closed' AND slot_at > now()")).rows.map((r) => new Date(r.slot_at));

  app.get("/public/callbacks/slots", async () => ({ slots: explainSlots(new Date(), await booked()).map((s) => s.toISOString()) }));

  app.post<{ Body: { kind: "intake" | "explain"; name: string; phone: string; language?: string; bestTime?: string; slotAt?: string; note?: string } }>(
    "/public/callbacks",
    {
      schema: {
        body: {
          type: "object",
          required: ["kind", "name", "phone"],
          additionalProperties: false,
          properties: {
            kind: { type: "string", enum: ["intake", "explain"] },
            name: { type: "string", minLength: 2, maxLength: 80 },
            phone: { type: "string", maxLength: 20 },
            language: { type: "string", enum: LANGUAGES },
            bestTime: { type: "string", maxLength: 80 },
            slotAt: { type: "string", format: "date-time" },
            note: { type: "string", maxLength: 1000 },
          },
        },
      },
    },
    async (req, reply) => {
      const b = req.body;
      const phone = normalisePhone(b.phone);
      if (!phone) throw new HttpError(400, "invalid_phone", "Enter a valid 10 digit mobile number");
      const open = await db.query("SELECT count(*)::int AS n FROM callbacks WHERE phone = $1 AND status IN ('new','no_answer')", [phone]);
      if (open.rows[0].n >= MAX_OPEN_PER_PHONE) throw new HttpError(409, "already_requested", "We already have your request and will call you soon");
      let slot: Date | null = null;
      if (b.kind === "explain") {
        if (!b.slotAt) throw new HttpError(400, "slot_required", "Pick a time for the call");
        slot = new Date(b.slotAt);
        if (!isValidSlot(slot, new Date())) throw new HttpError(400, "invalid_slot", "Please pick one of the times shown");
      }
      let id: string;
      try {
        id = (await db.query(
          "INSERT INTO callbacks (kind, name, phone, language, best_time, slot_at, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [b.kind, b.name.trim(), phone, b.language ?? "en", b.bestTime?.trim() ?? "", slot, b.note?.trim() ?? ""],
        )).rows[0].id;
      } catch (err) {
        if ((err as { constraint?: string }).constraint === "callbacks_slot_idx") throw new HttpError(409, "slot_taken", "Someone just took that time. Please pick another.");
        throw err;
      }
      const first = b.name.trim().split(/\s+/)[0];
      await d.sms(
        req, phone, b.kind === "explain" ? "explain_booked" : "callback_requested",
        b.kind === "explain"
          ? `Patch Up: thank you, ${first}. We'll call you on ${ist(slot!)} for a free 10-minute chat about how Patch Up works. No obligation.`
          : `Patch Up: thank you, ${first}. Someone from our team will call you${b.bestTime ? ` (${b.bestTime.trim()})` : " soon"} to understand what's happening and set things up with you.`,
      );
      reply.code(201);
      return { id };
    },
  );

  const view = async (r: Record<string, any>) => ({
    id: r.id, kind: r.kind, name: r.name, phone: r.phone, language: r.language, bestTime: r.best_time, slotAt: r.slot_at, note: r.note,
    status: r.status, attempts: r.attempts, adminNote: r.admin_note, calledAt: r.called_at, createdAt: r.created_at, caseId: r.case_id, caseCode: r.case_code ?? null,
    recordingUrl: r.recording_key ? await downloadUrl(d.uploads, r.recording_key) : null,
  });

  app.get<{ Querystring: { status?: "open" | "all" } }>("/admin/callbacks", async (req) => {
    requireAdmin(req);
    const where = req.query.status === "all" ? "" : "WHERE b.status IN ('new','no_answer')";
    const { rows } = await db.query(
      `SELECT b.*, c.code AS case_code FROM callbacks b LEFT JOIN cases c ON c.id = b.case_id ${where}
       ORDER BY COALESCE(b.slot_at, b.created_at) LIMIT 200`,
    );
    return { callbacks: await Promise.all(rows.map(view)) };
  });

  app.post<{ Params: { id: string }; Body: { status: "done" | "no_answer" | "closed"; note?: string } }>(
    "/admin/callbacks/:id",
    { schema: { params: { type: "object", properties: { id: uuid } }, body: { type: "object", required: ["status"], additionalProperties: false, properties: { status: { type: "string", enum: ["done", "no_answer", "closed"] }, note: { type: "string", maxLength: 4000 } } } } },
    async (req) => {
      requireAdmin(req);
      const r = await db.query(
        `UPDATE callbacks SET status = $2, attempts = attempts + CASE WHEN $2 IN ('done','no_answer') THEN 1 ELSE 0 END,
           admin_note = CASE WHEN $3::text IS NULL OR $3 = '' THEN admin_note ELSE $3 END,
           called_at = CASE WHEN $2 = 'done' THEN now() ELSE called_at END
         WHERE id = $1 RETURNING *`,
        [req.params.id, req.body.status, req.body.note?.trim() ?? null],
      );
      if (!r.rows[0]) throw new HttpError(404, "not_found");
      if (req.body.status === "no_answer") {
        await d.sms(req, r.rows[0].phone, "callback_missed", "Patch Up: we tried to call you just now. We'll try again soon, or you can start a case yourself any time on Patch Up.");
      }
      return { callback: await view(r.rows[0]) };
    },
  );

  app.post<{ Params: { id: string }; Body: { contentType: string } }>(
    "/admin/callbacks/:id/recording-url",
    { schema: { params: { type: "object", properties: { id: uuid } }, body: { type: "object", required: ["contentType"], properties: { contentType: { type: "string", enum: ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"] } } } } },
    async (req) => {
      requireAdmin(req);
      const ext = req.body.contentType.split("/")[1];
      const key = `intake-calls/${req.params.id}/${crypto.randomUUID()}.${ext}`;
      return { key, uploadUrl: await uploadUrl(d.uploads, key, req.body.contentType) };
    },
  );

  app.post<{ Params: { id: string }; Body: { key: string } }>(
    "/admin/callbacks/:id/recording",
    { schema: { params: { type: "object", properties: { id: uuid } }, body: { type: "object", required: ["key"], properties: { key: { type: "string", maxLength: 200 } } } } },
    async (req) => {
      requireAdmin(req);
      if (!req.body.key.startsWith(`intake-calls/${req.params.id}/`)) throw new HttpError(400, "invalid_key");
      const r = await db.query("UPDATE callbacks SET recording_key = $2 WHERE id = $1 RETURNING id", [req.params.id, req.body.key]);
      if (!r.rows[0]) throw new HttpError(404, "not_found");
      return { ok: true };
    },
  );

  // the most recent finished intake call for this phone, if it was in the last 30 days
  async function intakeFor(phone: string) {
    const r = await db.query("SELECT id FROM callbacks WHERE phone = $1 AND kind = 'intake' AND status = 'done' AND case_id IS NULL AND called_at > now() - interval '30 days' ORDER BY called_at DESC LIMIT 1", [phone]);
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async function intakeView(callbackId: string | null) {
    if (!callbackId) return null;
    const r = (await db.query("SELECT * FROM callbacks WHERE id = $1", [callbackId])).rows[0];
    if (!r) return null;
    return { calledAt: r.called_at, note: r.admin_note, recordingUrl: r.recording_key ? await downloadUrl(d.uploads, r.recording_key) : null };
  }
  return { intakeFor, intakeView };
}
