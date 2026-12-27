// v5 expert availability: each expert keeps weekly hours in India time plus days away, and the
// family gets suggested times when every expert in a sitting is free. India has no daylight
// saving, so IST is a fixed +5:30 and plain arithmetic is enough.

export const IST_OFFSET_MS = 330 * 60_000;
// [start, end] in minutes from IST midnight, e.g. [1080, 1260] is 18:00 to 21:00
export type Window = [number, number];
// keys "0".."6", Sunday is 0
export type Weekly = Record<string, Window[]>;

export interface ExpertHours {
  id: string;
  weekly: Weekly | null;
  away: string[]; // IST dates, YYYY-MM-DD
}
export interface Busy {
  start: number; // epoch ms
  end: number;
}

// an expert who hasn't set hours is treated as free 10:00 to 20:00 every day, so a new expert
// never blocks suggestions; the family still sees who hasn't set hours
export const DEFAULT_WEEKLY: Weekly = Object.fromEntries(Array.from({ length: 7 }, (_, d) => [String(d), [[600, 1200]]]));

const STEP_MIN = 30;
const BUFFER_MS = 15 * 60_000;
const PER_DAY = 2;

export function istParts(t: number): { date: string; weekday: number; minute: number } {
  const d = new Date(t + IST_OFFSET_MS);
  return { date: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

export function weeklyProblem(w: unknown): string | null {
  if (typeof w !== "object" || w === null || Array.isArray(w)) return "Weekly hours are not valid";
  for (const [day, wins] of Object.entries(w as Record<string, unknown>)) {
    if (!/^[0-6]$/.test(day) || !Array.isArray(wins) || wins.length > 4) return "Weekly hours are not valid";
    const sorted = [...(wins as unknown[])].map((x) => x as number[]).sort((a, b) => a[0] - b[0]);
    for (const [i, win] of sorted.entries()) {
      if (!Array.isArray(win) || win.length !== 2 || !win.every((n) => Number.isInteger(n) && n >= 0 && n <= 1440)) return "Weekly hours are not valid";
      if (win[1] - win[0] < 30) return "Each block needs at least 30 minutes";
      if (win[0] % 30 || win[1] % 30) return "Use half-hour steps";
      if (i > 0 && win[0] < sorted[i - 1][1]) return "Two blocks on the same day overlap";
    }
  }
  return null;
}

export function freeAt(e: ExpertHours, start: number, minutes: number): boolean {
  const p = istParts(start);
  if (e.away.includes(p.date)) return false;
  const end = p.minute + minutes;
  if (end > 1440) return false;
  return ((e.weekly ?? DEFAULT_WEEKLY)[String(p.weekday)] ?? []).some(([a, b]) => p.minute >= a && end <= b);
}

// up to `count` times from `earliest` (rounded up to the half hour) to the deadline, when every
// expert is inside their hours and nobody has another sitting within 15 minutes; at most two a
// day and at least two hours apart, so the family sees a spread of days
export function suggestSlots(input: { earliest: number; deadline: number; minutes: number; experts: ExpertHours[]; busy: Busy[]; count?: number }): Date[] {
  const count = input.count ?? 6;
  const step = STEP_MIN * 60_000;
  const out: number[] = [];
  const perDay = new Map<string, number[]>();
  for (let t = Math.ceil(input.earliest / step) * step; t + input.minutes * 60_000 <= input.deadline && out.length < count; t += step) {
    const end = t + input.minutes * 60_000;
    if (!input.experts.every((e) => freeAt(e, t, input.minutes))) continue;
    if (input.busy.some((b) => t < b.end + BUFFER_MS && end > b.start - BUFFER_MS)) continue;
    const day = istParts(t).date;
    const taken = perDay.get(day) ?? [];
    if (taken.length >= PER_DAY || taken.some((x) => Math.abs(x - t) < 2 * 3600_000)) continue;
    taken.push(t);
    perDay.set(day, taken);
    out.push(t);
  }
  return out.map((t) => new Date(t));
}
