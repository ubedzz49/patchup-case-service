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
