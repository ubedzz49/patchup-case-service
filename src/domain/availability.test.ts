import { describe, expect, it } from "vitest";
import { freeAt, istParts, suggestSlots, weeklyProblem, type ExpertHours } from "./availability.js";

// Monday 28 Dec 2026, 09:00 IST = 03:30 UTC
const MON_9 = Date.UTC(2026, 11, 28, 3, 30);
const H = 3600_000;
const evenings: ExpertHours = { id: "a", weekly: { "1": [[1080, 1260]], "2": [[1080, 1260]], "3": [[1080, 1260]] }, away: [] };

describe("availability", () => {
  it("reads India time", () => {
    expect(istParts(MON_9)).toEqual({ date: "2026-12-28", weekday: 1, minute: 540 });
  });
  it("checks a sitting fits inside a block", () => {
    expect(freeAt(evenings, MON_9 + 9 * H, 60)).toBe(true); // 18:00-19:00
    expect(freeAt(evenings, MON_9 + 11.5 * H, 60)).toBe(false); // 20:30-21:30 runs past 21:00
    expect(freeAt({ ...evenings, away: ["2026-12-28"] }, MON_9 + 9 * H, 60)).toBe(false);
  });
  it("suggests times every expert can make, two a day at most, spaced out", () => {
    const morning: ExpertHours = { id: "b", weekly: { "1": [[1080, 1200]], "2": [[1140, 1260]], "3": [[600, 720]] }, away: [] };
    const slots = suggestSlots({ earliest: MON_9, deadline: MON_9 + 5 * 24 * H, minutes: 60, experts: [evenings, morning], busy: [] });
    expect(slots.map((d) => istParts(d.getTime()))).toEqual([
      { date: "2026-12-28", weekday: 1, minute: 1080 },
      { date: "2026-12-29", weekday: 2, minute: 1140 },
    ]);
  });
  it("skips times next to another sitting", () => {
    const busy = [{ start: MON_9 + 9 * H, end: MON_9 + 10 * H }];
    const slots = suggestSlots({ earliest: MON_9, deadline: MON_9 + 15 * H, minutes: 30, experts: [evenings], busy });
    expect(slots.map((d) => istParts(d.getTime()).minute)).toEqual([1170]);
  });
  it("validates weekly hours", () => {
    expect(weeklyProblem({ "1": [[1080, 1260]] })).toBeNull();
    expect(weeklyProblem({ "7": [[1080, 1260]] })).not.toBeNull();
    expect(weeklyProblem({ "1": [[1080, 1095]] })).not.toBeNull();
    expect(weeklyProblem({ "1": [[600, 720], [700, 800]] })).not.toBeNull();
  });
});
