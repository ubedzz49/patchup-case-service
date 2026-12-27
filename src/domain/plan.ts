import { firstName, joinNames } from "./naming.js";

export type SittingKind = "one_on_one" | "huddle" | "joint" | "check_in";

export interface PlanParty {
  id: string;
  religion: string | null;
  name?: string;
}
export interface PlanExpert {
  id: string;
  name?: string;
}
export interface PlanScholar extends PlanExpert {
  religion: string;
}

// the three joint sittings tell a story: hear each other, understand each other, mend
export const JOINT_STAGES = ["Listening", "Understanding", "Mending"] as const;
// a family sitting gives every voice room: 60 minutes for two people, 15 more for each extra person
export function jointMinutes(people: number): number {
  return 60 + 15 * Math.max(0, people - 2);
}
export interface PlannedSitting {
  seq: number;
  kind: SittingKind;
  label: string;
  partyIds: string[];
  expertIds: string[];
  minutes: number;
  billable: boolean;
}

// the sitting model from the PRD (section 6), for any panel of one to three experts:
// - each person first sits alone with the panel: 15 minutes with the scholar of their faith and 15
//   with the psychologist, or 30 minutes with the one expert when there is only one kind
// - then three rounds of: an unbilled 10-minute panel prep (only when there are two or more
//   experts to prepare together), the family sitting, and 15-minute check-ins between them
// labels use people's names, never "Party A": "Sana's call with Dr. Meera Kapoor (psychologist)"
export function buildPlan(parties: PlanParty[], psychologist: PlanExpert | null, scholars: PlanScholar[]): PlannedSitting[] {
  if (!psychologist && scholars.length === 0) throw new Error("a panel needs at least one expert");
  const out: Omit<PlannedSitting, "seq">[] = [];
  const allExperts = [...(psychologist ? [psychologist.id] : []), ...scholars.map((s) => s.id)];
  const who = (p: PlanParty, i: number) => (p.name && firstName(p.name)) || `Family member ${i + 1}`;
  const expert = (e: PlanExpert, role: string) => `${e.name ?? `the ${role}`} (${role})`;
  const together = joinNames(parties.map((p, i) => who(p, i)));
  // with two scholars each person sits with the one of their own faith; otherwise alternate
  const scholarFor = (p: PlanParty, i: number) => scholars.find((s) => s.religion === p.religion) ?? scholars[i % scholars.length];
  const solo = allExperts.length === 1 ? (psychologist ? expert(psychologist, "psychologist") : expert(scholars[0], "scholar")) : null;

  parties.forEach((p, i) => {
    const scholar = scholars.length ? scholarFor(p, i) : null;
    const both = !!psychologist && !!scholar;
    if (scholar) out.push({ kind: "one_on_one", label: `${who(p, i)}'s call with ${expert(scholar, "scholar")}`, partyIds: [p.id], expertIds: [scholar.id], minutes: both ? 15 : 30, billable: true });
    if (psychologist) out.push({ kind: "one_on_one", label: `${who(p, i)}'s call with ${expert(psychologist, "psychologist")}`, partyIds: [p.id], expertIds: [psychologist.id], minutes: both ? 15 : 30, billable: true });
  });

  const everyone = parties.map((p) => p.id);
  for (let round = 1; round <= 3; round++) {
    const stage = JOINT_STAGES[round - 1];
    // one expert has no one to prepare with, so there is no panel prep
    if (allExperts.length > 1) out.push({ kind: "huddle", label: `Panel prep before “${stage}”`, partyIds: [], expertIds: allExperts, minutes: 10, billable: false });
    out.push({ kind: "joint", label: `${together}, together: ${stage}`, partyIds: everyone, expertIds: allExperts, minutes: jointMinutes(parties.length), billable: true });
    if (round < 3) {
      parties.forEach((p, i) => out.push({ kind: "check_in", label: `${who(p, i)}'s check-in with ${solo ?? "the panel"}`, partyIds: [p.id], expertIds: allExperts, minutes: 15, billable: true }));
    }
  }
  return out.map((s, i) => ({ ...s, seq: i + 1 }));
}
