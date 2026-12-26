// the user proposes 2 to 5 options; each must be in the future (at least 2 minutes, so a
// party has time to open the link) and inside the 30-day case window
export function validateOptions(options: Date[], now: Date, deadline: Date): string | null {
  if (options.length < 1 || options.length > 5) return "Propose between 1 and 5 times";
  const seen = new Set<number>();
  for (const d of options) {
    if (Number.isNaN(d.getTime())) return "One of the times is not valid";
    if (d.getTime() < now.getTime() + 2 * 60_000) return "Times must be in the future";
    if (d.getTime() > deadline.getTime()) return "All sittings must happen within 30 days of the case starting";
    if (seen.has(d.getTime())) return "The same time is listed twice";
    seen.add(d.getTime());
  }
  return null;
}

// an option can be confirmed once every expert in the sitting has ticked it
export function confirmable(expertIds: string[], picksForOption: string[]): boolean {
  const picked = new Set(picksForOption);
  return expertIds.every((e) => picked.has(e));
}

// people can join from 15 minutes before the start until an hour after the planned end
export function joinWindowOpen(scheduledAt: Date, minutes: number, now: Date): boolean {
  const start = scheduledAt.getTime() - 15 * 60_000;
  const end = scheduledAt.getTime() + (minutes + 60) * 60_000;
  return now.getTime() >= start && now.getTime() <= end;
}
