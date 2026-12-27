import { describe, expect, it } from "vitest";
import { buildPlan, jointMinutes } from "./plan.js";
import { screen } from "./screening.js";
import { confirmable, joinWindowOpen, validateOptions } from "./scheduling.js";

const A = { id: "a", religion: "islam" };
const B = { id: "b", religion: "hinduism" };

describe("buildPlan", () => {
  it("builds the 14-sitting plan with one scholar", () => {
    const plan = buildPlan([A, B], { id: "psy" }, [{ id: "sch", religion: "islam" }]);
    expect(plan).toHaveLength(14);
    expect(plan.map((s) => s.kind)).toEqual([
      "one_on_one", "one_on_one", "one_on_one", "one_on_one",
      "huddle", "joint", "check_in", "check_in",
      "huddle", "joint", "check_in", "check_in",
      "huddle", "joint",
    ]);
    const billed = plan.filter((s) => s.billable).reduce((n, s) => n + s.minutes, 0);
    expect(billed).toBe(300);
    expect(plan.filter((s) => s.kind === "huddle").every((s) => !s.billable && s.partyIds.length === 0)).toBe(true);
    expect(plan.map((s) => s.seq)).toEqual(plan.map((_, i) => i + 1));
  });

  it("gives 30 minutes with the psychologist when there is no scholar", () => {
    const plan = buildPlan([A, B], { id: "psy" }, []);
    const ones = plan.filter((s) => s.kind === "one_on_one");
    expect(ones).toHaveLength(2);
    expect(ones.every((s) => s.minutes === 30 && s.expertIds.join() === "psy")).toBe(true);
    expect(plan.find((s) => s.kind === "joint")!.expertIds).toEqual(["psy"]);
    expect(plan.some((s) => s.kind === "huddle")).toBe(false);
  });

  it("matches each party with the scholar of their own faith when there are two", () => {
    const plan = buildPlan([A, B], { id: "psy" }, [{ id: "s-hindu", religion: "hinduism" }, { id: "s-muslim", religion: "islam" }]);
    const scholarSittings = plan.filter((s) => s.label.includes("scholar"));
    expect(scholarSittings[0]).toMatchObject({ partyIds: ["a"], expertIds: ["s-muslim"] });
    expect(scholarSittings[1]).toMatchObject({ partyIds: ["b"], expertIds: ["s-hindu"] });
    expect(plan.find((s) => s.kind === "joint")!.expertIds).toEqual(["psy", "s-hindu", "s-muslim"]);
  });
});

describe("flexible panels", () => {
  it("has no panel prep when the psychologist is the only expert", () => {
    const plan = buildPlan([{ ...A, name: "Sana" }, { ...B, name: "Rashid" }], { id: "psy", name: "Dr. Meera Kapoor" }, []);
    expect(plan.some((s) => s.kind === "huddle")).toBe(false);
    expect(plan).toHaveLength(2 + 3 + 4);
    expect(plan.map((s) => s.label)).toContain("Sana's check-in with Dr. Meera Kapoor (psychologist)");
    expect(plan.filter((s) => s.billable).reduce((n, s) => n + s.minutes, 0)).toBe(60 + 180 + 60);
  });
  it("works with only a scholar: 30 minutes each, no panel prep", () => {
    const plan = buildPlan([A, B], null, [{ id: "sch", religion: "islam", name: "Maulana Arif" }]);
    const ones = plan.filter((s) => s.kind === "one_on_one");
    expect(ones.map((s) => [s.minutes, s.expertIds.join()])).toEqual([[30, "sch"], [30, "sch"]]);
    expect(plan.some((s) => s.kind === "huddle")).toBe(false);
    expect(plan.find((s) => s.kind === "joint")!.expertIds).toEqual(["sch"]);
  });
  it("keeps panel prep for two scholars without a psychologist", () => {
    const plan = buildPlan([A, B], null, [{ id: "s-hindu", religion: "hinduism" }, { id: "s-muslim", religion: "islam" }]);
    expect(plan.filter((s) => s.kind === "huddle")).toHaveLength(3);
    expect(plan.filter((s) => s.kind === "one_on_one").map((s) => [s.partyIds[0], s.expertIds[0], s.minutes])).toEqual([["a", "s-muslim", 30], ["b", "s-hindu", 30]]);
  });
  it("refuses a panel with no experts", () => {
    expect(() => buildPlan([A, B], null, [])).toThrow();
  });
});

describe("group cases", () => {
  it("plans one-on-ones and check-ins for each of four people, with longer family sittings", () => {
    const people = ["Imran", "Salman", "Ayesha", "Farhan"].map((name, i) => ({ id: `p${i}`, religion: "islam", name }));
    const plan = buildPlan(people, { id: "psy" }, [{ id: "sch", religion: "islam" }]);
    expect(plan.filter((s) => s.kind === "one_on_one")).toHaveLength(8);
    expect(plan.filter((s) => s.kind === "check_in")).toHaveLength(8);
    const joint = plan.find((s) => s.kind === "joint")!;
    expect(joint.minutes).toBe(90);
    expect(joint.partyIds).toEqual(["p0", "p1", "p2", "p3"]);
    expect(joint.label).toBe("Imran, Salman, Ayesha & Farhan, together: Listening");
  });
  it("adds 15 minutes per person beyond two", () => {
    expect([2, 3, 4].map(jointMinutes)).toEqual([60, 75, 90]);
  });
});

describe("plan labels", () => {
  it("uses first names and expert names, never Party A/B", () => {
    const plan = buildPlan(
      [{ ...A, name: "sana khan" }, { ...B, name: "Rashid Ali" }],
      { id: "psy", name: "Dr. Meera Kapoor" },
      [{ id: "sch", religion: "islam", name: "Maulana Arif Qasmi" }],
    );
    const labels = plan.map((s) => s.label);
    expect(labels[0]).toBe("Sana's call with Maulana Arif Qasmi (scholar)");
    expect(labels[1]).toBe("Sana's call with Dr. Meera Kapoor (psychologist)");
    expect(labels).toContain("Sana & Rashid, together: Listening");
    expect(labels).toContain("Sana & Rashid, together: Mending");
    expect(labels).toContain("Rashid's check-in with the panel");
    expect(labels.join()).not.toMatch(/Party [AB]/);
  });
});

describe("screen", () => {
  const none = { physicalHarm: false, threatsOrFear: false, dowryOrAbuse: false, selfHarm: false, courtOrPolice: false };
  it("passes when nothing is ticked", () => expect(screen(none)).toEqual({ ok: true }));
  it("blocks safety, self harm and legal matters", () => {
    expect(screen({ ...none, dowryOrAbuse: true })).toEqual({ ok: false, reason: "safety" });
    expect(screen({ ...none, selfHarm: true, physicalHarm: true })).toEqual({ ok: false, reason: "self_harm" });
    expect(screen({ ...none, courtOrPolice: true })).toEqual({ ok: false, reason: "legal" });
  });
});

describe("scheduling", () => {
  const now = new Date("2027-01-01T10:00:00Z");
  const deadline = new Date("2027-01-31T10:00:00Z");
  it("rejects past, duplicate and out-of-window times", () => {
    expect(validateOptions([new Date("2027-01-01T09:00:00Z")], now, deadline)).toMatch(/future/);
    expect(validateOptions([new Date("2027-02-05T09:00:00Z")], now, deadline)).toMatch(/30 days/);
    const t = new Date("2027-01-02T09:00:00Z");
    expect(validateOptions([t, new Date(t)], now, deadline)).toMatch(/twice/);
    expect(validateOptions([t], now, deadline)).toBeNull();
  });
  it("needs every expert to pick an option", () => {
    expect(confirmable(["p", "s"], ["p"])).toBe(false);
    expect(confirmable(["p", "s"], ["s", "p"])).toBe(true);
  });
  it("opens the room 15 minutes early and closes an hour after the end", () => {
    const at = new Date("2027-01-02T10:00:00Z");
    expect(joinWindowOpen(at, 60, new Date("2027-01-02T09:44:00Z"))).toBe(false);
    expect(joinWindowOpen(at, 60, new Date("2027-01-02T09:46:00Z"))).toBe(true);
    expect(joinWindowOpen(at, 60, new Date("2027-01-02T12:01:00Z"))).toBe(false);
  });
});
