// pure rules for v2 trust and safety

export const USER_REPORT_REASONS = ["unprofessional", "biased", "no_show", "pressure", "privacy", "other"] as const;
export const EXPERT_REPORT_REASONS = ["abuse", "threats", "pressure", "bias_demand", "other"] as const;

// two stars or fewer opens a "what went wrong" form that becomes a report
export const LOW_RATING = 2;
export const needsProblemReport = (stars: number) => stars <= LOW_RATING;

// recordings are kept until RETENTION after the last meeting of a closed case, unless a report is open
export function retentionDue(lastActivity: Date, now: Date, graceMs: number, hasOpenReport: boolean): boolean {
  if (hasOpenReport) return false;
  return now.getTime() - lastActivity.getTime() >= graceMs;
}

// a party link keeps working for a few days after the case closes (to read the outcome), then stops
export const PARTY_LINK_DAYS_AFTER_CLOSE = 3;
export function partyLinkExpired(closedAt: Date | null, now: Date): boolean {
  return !!closedAt && now.getTime() - closedAt.getTime() > PARTY_LINK_DAYS_AFTER_CLOSE * 86_400_000;
}

// the chat transcript sent after a conduct closure stays readable for 30 days
export const TRANSCRIPT_DAYS = 30;
