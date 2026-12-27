import type pg from "pg";
import { internalCall } from "./http/internal-client.js";
import { logger } from "./logger.js";

const MEETING_URL = process.env.MEETING_SERVICE_URL ?? "http://meeting-service:4003";
const CASE_SELF = `http://127.0.0.1:${process.env.PORT ?? 4001}`;

// paid sittings whose join window has closed get finished here: the room is ended (which
// settles attendance) or, if nobody ever opened it, it completes with nobody present so the
// payment is refunded. In-process timer: fine for one replica, move to a scheduler to scale out
export function startSittingSweep(db: pg.Pool, everyMs = 60_000) {
  const tick = async () => {
    try {
      const { rows } = await db.query(
        "SELECT id FROM sittings WHERE status = 'paid' AND scheduled_at + ((minutes + 60) || ' minutes')::interval < now() LIMIT 20",
      );
      for (const r of rows) {
        const res = await internalCall<{ noRoom?: boolean }>(MEETING_URL, "/internal/rooms/end", { body: { sittingId: r.id } });
        if (res.noRoom) {
          await internalCall(CASE_SELF, `/internal/sittings/${r.id}/complete`, { body: { billableMinutes: 0, expertsPresent: [], partiesPresent: [] } });
        }
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "sitting sweep failed");
    }
  };
  return setInterval(tick, everyMs);
}

// deadline reminders (7 and 2 days), the day-30 rule and the 7-day follow-up rule; the logic
// lives behind /internal/deadlines/run so tests can trigger it
export function startDeadlineSweep(everyMs = 5 * 60_000) {
  const tick = () =>
    internalCall<Record<string, number>>(CASE_SELF, "/internal/deadlines/run", { body: {} })
      .then((r) => Object.values(r).some(Boolean) && logger.info(r, "deadline sweep"))
      .catch((err) => logger.warn({ err: (err as Error).message }, "deadline sweep failed"));
  return setInterval(tick, everyMs);
}

// recordings of closed cases are deleted RECORDING_RETENTION_HOURS (72) after the last meeting
// unless a report is open; the rule lives behind /internal/retention/run so tests can trigger it
export function startRetentionSweep(everyMs = 10 * 60_000) {
  const tick = () =>
    internalCall<{ purged: string[] }>(CASE_SELF, "/internal/retention/run", { body: {} })
      .then((r) => r.purged.length && logger.info({ purged: r.purged.length }, "recordings purged"))
      .catch((err) => logger.warn({ err: (err as Error).message }, "retention sweep failed"));
  return setInterval(tick, everyMs);
}

// sitting reminders 24 h and 1 h before; the logic lives behind /internal/reminders/run
export function startReminderSweep(everyMs = 5 * 60_000) {
  const tick = () =>
    internalCall<{ sent: number }>(CASE_SELF, "/internal/reminders/run", { body: {} })
      .then((r) => r.sent && logger.info(r, "reminders sent"))
      .catch((err) => logger.warn({ err: (err as Error).message }, "reminder sweep failed"));
  return setInterval(tick, everyMs);
}
