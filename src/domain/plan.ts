export type SittingKind = "one_on_one" | "huddle" | "joint" | "check_in";

export interface PlanParty {
  id: string;
  religion: string | null;
}
export interface PlanScholar {
  id: string;
  religion: string;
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
export function buildPlan(parties: PlanParty[], psychologistId: string, scholars: PlanScholar[]): PlannedSitting[] {
  const out: Omit<PlannedSitting, "seq">[] = [];
  const allExperts = [psychologistId, ...scholars.map((s) => s.id)];
  const letter = (i: number) => String.fromCharCode(65 + i);

  parties.forEach((p, i) => {
    if (scholars.length === 0) {
      out.push({ kind: "one_on_one", label: `Party ${letter(i)} with psychologist`, partyIds: [p.id], expertIds: [psychologistId], minutes: 30, billable: true });
      return;
    }
    // with two scholars each party sits with the one of their own faith; otherwise alternate
    const scholar = scholars.find((s) => s.religion === p.religion) ?? scholars[i % scholars.length];
    out.push({ kind: "one_on_one", label: `Party ${letter(i)} with scholar`, partyIds: [p.id], expertIds: [scholar.id], minutes: 15, billable: true });
    out.push({ kind: "one_on_one", label: `Party ${letter(i)} with psychologist`, partyIds: [p.id], expertIds: [psychologistId], minutes: 15, billable: true });
  });

  const everyone = parties.map((p) => p.id);
  for (let round = 1; round <= 3; round++) {
    out.push({ kind: "huddle", label: `Panel huddle before joint session ${round}`, partyIds: [], expertIds: allExperts, minutes: 10, billable: false });
    out.push({ kind: "joint", label: round === 3 ? "Joint session 3: resolution" : `Joint session ${round}`, partyIds: everyone, expertIds: allExperts, minutes: 60, billable: true });
    if (round < 3) {
      parties.forEach((p, i) => out.push({ kind: "check_in", label: `Check-in: Party ${letter(i)}`, partyIds: [p.id], expertIds: allExperts, minutes: 15, billable: true }));
    }
  }
  return out.map((s, i) => ({ ...s, seq: i + 1 }));
}
