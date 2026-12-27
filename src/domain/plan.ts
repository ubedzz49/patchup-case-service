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

// the sitting model from the PRD (section 6). Each party first meets the scholar and the
// psychologist separately for 15 minutes (or the psychologist alone for 30 when there is no
// scholar), then three rounds of: unbilled 10-minute panel huddle, 60-minute joint session,
// and 15-minute check-ins per party between joint sessions
// labels use people's names, never "Party A": "Sana's call with Dr. Meera Kapoor (psychologist)"
export function buildPlan(parties: PlanParty[], psychologist: PlanExpert, scholars: PlanScholar[]): PlannedSitting[] {
  const out: Omit<PlannedSitting, "seq">[] = [];
  const psychologistId = psychologist.id;
  const allExperts = [psychologistId, ...scholars.map((s) => s.id)];
  const who = (p: PlanParty, i: number) => (p.name && firstName(p.name)) || `Family member ${i + 1}`;
  const expert = (e: PlanExpert, role: string) => `${e.name ?? `the ${role}`} (${role})`;
  const together = joinNames(parties.map((p, i) => who(p, i)));

  parties.forEach((p, i) => {
    if (scholars.length === 0) {
      out.push({ kind: "one_on_one", label: `${who(p, i)}'s call with ${expert(psychologist, "psychologist")}`, partyIds: [p.id], expertIds: [psychologistId], minutes: 30, billable: true });
      return;
    }
    // with two scholars each party sits with the one of their own faith; otherwise alternate
    const scholar = scholars.find((s) => s.religion === p.religion) ?? scholars[i % scholars.length];
    out.push({ kind: "one_on_one", label: `${who(p, i)}'s call with ${expert(scholar, "scholar")}`, partyIds: [p.id], expertIds: [scholar.id], minutes: 15, billable: true });
    out.push({ kind: "one_on_one", label: `${who(p, i)}'s call with ${expert(psychologist, "psychologist")}`, partyIds: [p.id], expertIds: [psychologistId], minutes: 15, billable: true });
  });

  const everyone = parties.map((p) => p.id);
  for (let round = 1; round <= 3; round++) {
    const stage = JOINT_STAGES[round - 1];
    out.push({ kind: "huddle", label: `Panel prep before “${stage}”`, partyIds: [], expertIds: allExperts, minutes: 10, billable: false });
    out.push({ kind: "joint", label: `${together}, together: ${stage}`, partyIds: everyone, expertIds: allExperts, minutes: jointMinutes(parties.length), billable: true });
    if (round < 3) {
      parties.forEach((p, i) => out.push({ kind: "check_in", label: `${who(p, i)}'s check-in with the panel`, partyIds: [p.id], expertIds: allExperts, minutes: 15, billable: true }));
    }
  }
  return out.map((s, i) => ({ ...s, seq: i + 1 }));
}
