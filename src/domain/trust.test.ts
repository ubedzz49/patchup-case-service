import { describe, expect, it } from "vitest";
import { needsProblemReport, partyLinkExpired, retentionDue } from "./trust.js";

const day = 86_400_000;

describe("needsProblemReport", () => {
  it("opens a report at two stars or fewer", () => {
    expect([1, 2, 3, 4, 5].map(needsProblemReport)).toEqual([true, true, false, false, false]);
  });
});

describe("retentionDue", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  it("is due three days after the last meeting", () => {
    expect(retentionDue(new Date(now.getTime() - 3 * day), now, 3 * day, false)).toBe(true);
    expect(retentionDue(new Date(now.getTime() - 2 * day), now, 3 * day, false)).toBe(false);
  });
  it("waits while a report is open", () => {
    expect(retentionDue(new Date(now.getTime() - 10 * day), now, 3 * day, true)).toBe(false);
  });
});

describe("partyLinkExpired", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  it("works while open and for three days after close", () => {
    expect(partyLinkExpired(null, now)).toBe(false);
    expect(partyLinkExpired(new Date(now.getTime() - 2 * day), now)).toBe(false);
    expect(partyLinkExpired(new Date(now.getTime() - 4 * day), now)).toBe(true);
  });
});
