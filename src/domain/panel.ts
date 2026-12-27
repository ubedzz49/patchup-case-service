// pure rules for v3 panel tools

export const RESCHEDULE_MIN_HOURS = 6;
// the family can move a confirmed sitting until 6 hours before it starts
export function canReschedule(scheduledAt: Date, now: Date): boolean {
  return scheduledAt.getTime() - now.getTime() >= RESCHEDULE_MIN_HOURS * 3_600_000;
}

// which reminder is due for a sitting right now, if any. Each fires once per scheduled time
// (a reschedule gets fresh reminders); the 1 h one wins when both windows overlap
export function reminderDue(scheduledAt: Date, now: Date, sent: Set<string>): "24h" | "1h" | null {
  const left = scheduledAt.getTime() - now.getTime();
  if (left <= 0) return null;
  if (left <= 3_600_000) return sent.has("1h") ? null : "1h";
  if (left <= 24 * 3_600_000) return sent.has("24h") || sent.has("1h") ? null : "24h";
  return null;
}

// deadline alerts at 7 and 2 days left, then the case closes itself once the 30 days are over
export const DEADLINE_ALERTS = [7, 2] as const;
export function deadlineAction(deadline: Date, now: Date, sent: string[]): { kind: "alert"; days: number } | { kind: "close" } | null {
  const msLeft = deadline.getTime() - now.getTime();
  if (msLeft <= 0) return { kind: "close" };
  const daysLeft = msLeft / 86_400_000;
  for (const d of DEADLINE_ALERTS) {
    if (daysLeft <= d && !sent.includes(`d${d}`)) return { kind: "alert", days: d };
  }
  return null;
}

// which sittings a mediator may join: the panel huddles and the joint sessions
export const MEDIATOR_SITTING_KINDS = ["huddle", "joint"] as const;
