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

// panel notes are written after a sitting, so every expert can read them before the next one
export function canWriteNote(sittingStatus: string): boolean {
  return sittingStatus === "completed";
}

// the understanding note sums up what the family agreed; it only makes sense after the family has
// sat together at least once
export function canPublishUnderstanding(jointsCompleted: number): boolean {
  return jointsCompleted >= 1;
}

// a family's words about an expert are only kept as a public testimonial when the rating is kind
// enough to be one; the rater stays anonymous
export const TESTIMONIAL_MIN_STARS = 4;
export function keepTestimonial(stars: number, text: string | undefined): string | null {
  const t = text?.trim() ?? "";
  return stars >= TESTIMONIAL_MIN_STARS && t.length >= 10 ? t : null;
}

// a mediator is a trusted elder or friend the family adds: a valid mobile that isn't one of the
// people in the dispute
export function mediatorProblem(phone: string, partyPhones: string[]): string | null {
  const p = phone.replace(/[^\d]/g, "").slice(-10);
  if (!/^[6-9]\d{9}$/.test(p)) return "Enter a valid 10 digit mobile number for the mediator";
  if (partyPhones.includes(p)) return "The mediator can't be one of the people in the disagreement";
  return null;
}
