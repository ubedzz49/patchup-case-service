import { describe, expect, it } from "vitest";
import { explainSlots, isValidSlot, normalisePhone } from "./callbacks.js";

// 2026-12-28 09:00 IST
const now = new Date("2026-12-28T03:30:00Z");
const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16);

describe("explain call slots", () => {
  it("offers half-hour slots between 10:00 and 18:30 IST, at least an hour ahead", () => {
    const s = explainSlots(now, []);
    expect(ist(s[0])).toBe("2026-12-28T10:00");
    expect(s.filter((d) => ist(d).startsWith("2026-12-28"))).toHaveLength(18);
    expect(ist(s[17])).toBe("2026-12-28T18:30");
  });
  it("skips booked slots and the next hour", () => {
    const late = new Date("2026-12-28T09:45:00Z"); // 15:15 IST
    const booked = [new Date("2026-12-28T11:00:00Z")]; // 16:30 IST
    const s = explainSlots(late, booked).map(ist);
    expect(s).not.toContain("2026-12-28T16:30");
    expect(s[0]).toBe("2026-12-28T17:00");
  });
  it("validates a chosen slot", () => {
    expect(isValidSlot(new Date("2026-12-28T05:30:00Z"), now)).toBe(true); // 11:00 IST
    expect(isValidSlot(new Date("2026-12-28T05:40:00Z"), now)).toBe(false); // 11:10
    expect(isValidSlot(new Date("2026-12-28T14:30:00Z"), now)).toBe(false); // 20:00
    expect(isValidSlot(new Date("2026-12-28T03:45:00Z"), now)).toBe(false); // 09:15, too soon anyway
  });
  it("normalises Indian mobile numbers", () => {
    expect(normalisePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalisePhone("12345")).toBeNull();
  });
});
