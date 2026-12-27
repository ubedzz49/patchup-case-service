// pure rules for v4 call requests

export const EXPLAIN_MINUTES = 10;
export const SLOT_STEP_MIN = 30;
export const SLOT_FIRST_HOUR = 10; // IST
export const SLOT_LAST_HOUR = 19; // last slot starts at 18:30 IST
export const SLOT_DAYS = 3;
export const MAX_OPEN_PER_PHONE = 2;
const IST_MS = 330 * 60_000;

// free "Explain Patch Up first" slots for the next few days: every half hour, 10:00 to 18:30 IST,
// at least an hour from now, minus the ones already booked
export function explainSlots(now: Date, booked: Date[]): Date[] {
  const taken = new Set(booked.map((d) => d.getTime()));
  const out: Date[] = [];
  const istNow = new Date(now.getTime() + IST_MS);
  const day0 = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate());
  for (let d = 0; d <= SLOT_DAYS; d++) {
    for (let m = SLOT_FIRST_HOUR * 60; m < SLOT_LAST_HOUR * 60; m += SLOT_STEP_MIN) {
      const at = new Date(day0 + d * 86_400_000 + m * 60_000 - IST_MS);
      if (at.getTime() - now.getTime() < 60 * 60_000) continue;
      if (!taken.has(at.getTime())) out.push(at);
    }
  }
  return out;
}

export function isValidSlot(at: Date, now: Date): boolean {
  const ist = new Date(at.getTime() + IST_MS);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return (
    at.getUTCSeconds() === 0 && at.getUTCMilliseconds() === 0 && mins % SLOT_STEP_MIN === 0 &&
    mins >= SLOT_FIRST_HOUR * 60 && mins < SLOT_LAST_HOUR * 60 &&
    at.getTime() - now.getTime() >= 60 * 60_000 && at.getTime() - now.getTime() <= (SLOT_DAYS + 1) * 86_400_000
  );
}

export function normalisePhone(raw: string): string | null {
  const p = raw.replace(/[^\d]/g, "").slice(-10);
  return /^[6-9]\d{9}$/.test(p) ? p : null;
}

// an intake call made in the last 30 days follows the caller into the case they register
export const INTAKE_LINK_DAYS = 30;
