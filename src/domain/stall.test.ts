import { describe, expect, it } from "vitest";
import { autoForfeitDue, canExtend, classifyStall } from "./stall.js";

const s = (status: string, expertIds: string[] = ["psy", "sch"], pickedBy: string[] = []) => ({ status, expertIds, pickedBy });

describe("classifyStall", () => {
  it("closes quietly when nothing is left open", () => {
    expect(classifyStall([s("completed"), s("cancelled"), s("missed")])).toEqual({ waitingOn: "nobody", unresponsiveExperts: [] });
  });
  it("blames only the experts who never picked a proposed time", () => {
    expect(classifyStall([s("completed"), s("proposing", ["psy", "sch"], ["psy"])])).toEqual({ waitingOn: "experts", unresponsiveExperts: ["sch"] });
  });
  it("waits on the family when times were never proposed, confirmed or paid", () => {
    expect(classifyStall([s("planned")]).waitingOn).toBe("family");
    expect(classifyStall([s("scheduled")]).waitingOn).toBe("family");
    expect(classifyStall([s("proposing", ["psy"], ["psy"])]).waitingOn).toBe("family");
  });
  it("sends mixed cases to our team, still naming the silent experts", () => {
    expect(classifyStall([s("planned"), s("proposing", ["psy", "sch"], [])])).toEqual({ waitingOn: "family", unresponsiveExperts: ["psy", "sch"] });
  });
});

describe("follow-up window", () => {
  const at = new Date("2027-02-01T10:00:00Z");
  const day = (n: number) => new Date(at.getTime() + n * 86_400_000);
  it("forfeits after 7 days only if nobody reached the family", () => {
    expect(autoForfeitDue(at, [], day(6.9))).toBe(false);
    expect(autoForfeitDue(at, [{ reached: false }, { reached: false }], day(7))).toBe(true);
    expect(autoForfeitDue(at, [{ reached: false }, { reached: true }], day(30))).toBe(false);
  });
  it("extends once", () => {
    expect(canExtend(null)).toBe(true);
    expect(canExtend(at)).toBe(false);
  });
});
