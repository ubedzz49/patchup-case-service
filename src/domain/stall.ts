// what happens when a case reaches day 30 without an outcome (Ubed 12-27):
// - experts who never replied get nothing; those who sat are already paid for their minutes,
//   and the rest goes back to the family
// - if the family is the one holding things up, our team calls them: extend 15 days once, or
//   close with or without a refund. No answer for a week means no refund

export const EXTENSION_DAYS = 15;
export const CONTACT_WINDOW_DAYS = 7;

export interface StallSitting {
  status: string;
  expertIds: string[];
  // experts who picked at least one of the proposed times
  pickedBy: string[];
}

export type WaitingOn = "nobody" | "experts" | "family";

export function classifyStall(sittings: StallSitting[]): { waitingOn: WaitingOn; unresponsiveExperts: string[] } {
  const unresponsive = new Set<string>();
  let familyBlocked = false;
  for (const s of sittings) {
    if (s.status === "planned" || s.status === "scheduled") familyBlocked = true;
    if (s.status === "proposing") {
      const missing = s.expertIds.filter((e) => !s.pickedBy.includes(e));
      if (missing.length) missing.forEach((e) => unresponsive.add(e));
      // every expert picked: the family only had to confirm
      else familyBlocked = true;
    }
  }
  const unresponsiveExperts = [...unresponsive].sort();
  // mixed cases go to our team too: they decide with the full picture
  if (familyBlocked) return { waitingOn: "family", unresponsiveExperts };
  if (unresponsiveExperts.length) return { waitingOn: "experts", unresponsiveExperts };
  return { waitingOn: "nobody", unresponsiveExperts };
}

// a stalled case closes with no refund once a week passes and nobody reached the family
export function autoForfeitDue(stalledAt: Date, contacts: { reached: boolean }[], now: Date): boolean {
  if (contacts.some((c) => c.reached)) return false;
  return now.getTime() - stalledAt.getTime() >= CONTACT_WINDOW_DAYS * 86_400_000;
}

export function canExtend(extendedAt: Date | null): boolean {
  return extendedAt === null;
}
