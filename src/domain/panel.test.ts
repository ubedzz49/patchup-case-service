import { describe, expect, it } from "vitest";
import { canReschedule, deadlineAction, reminderDue } from "./panel.js";

const h = 3_600_000;
const now = new Date("2026-12-27T10:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms);

describe("canReschedule", () => {
  it("allows moving a sitting until six hours before", () => {
    expect(canReschedule(at(7 * h), now)).toBe(true);
    expect(canReschedule(at(6 * h), now)).toBe(true);
    expect(canReschedule(at(5 * h), now)).toBe(false);
  });
});

describe("reminderDue", () => {
  it("sends 24 h then 1 h, once each", () => {
    expect(reminderDue(at(30 * h), now, new Set())).toBeNull();
    expect(reminderDue(at(20 * h), now, new Set())).toBe("24h");
    expect(reminderDue(at(20 * h), now, new Set(["24h"]))).toBeNull();
    expect(reminderDue(at(0.5 * h), now, new Set(["24h"]))).toBe("1h");
    expect(reminderDue(at(0.5 * h), now, new Set(["24h", "1h"]))).toBeNull();
  });
  it("skips the 24 h reminder for a sitting booked less than an hour ahead", () => {
    expect(reminderDue(at(0.5 * h), now, new Set())).toBe("1h");
    expect(reminderDue(at(-1), now, new Set())).toBeNull();
  });
});

describe("deadlineAction", () => {
  const d = 86_400_000;
  it("alerts at 7 and 2 days left, then closes", () => {
    expect(deadlineAction(at(10 * d), now, [])).toBeNull();
    expect(deadlineAction(at(6.5 * d), now, [])).toEqual({ kind: "alert", days: 7 });
    expect(deadlineAction(at(6.5 * d), now, ["d7"])).toBeNull();
    expect(deadlineAction(at(1.5 * d), now, ["d7"])).toEqual({ kind: "alert", days: 2 });
    expect(deadlineAction(at(-1), now, ["d7", "d2"])).toEqual({ kind: "close" });
  });
});
