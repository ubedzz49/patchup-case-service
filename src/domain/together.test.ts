import { describe, expect, it } from "vitest";
import { topPartners, type Partner } from "./together.js";

const p = (id: string, kind: Partner["kind"], cases: number, mended: number): Partner => ({ id, name: id, kind, cases, mended });

describe("topPartners", () => {
  it("ranks by mended cases, then rate, then cases, three per kind", () => {
    const r = topPartners([
      p("john", "psychologist", 5, 3), p("meera", "psychologist", 3, 3), p("farhan", "psychologist", 9, 4),
      p("anjali", "psychologist", 2, 1), p("ajay", "scholar", 3, 3), p("vivek", "scholar", 4, 0),
    ]);
    expect(r.psychologists.map((x) => x.id)).toEqual(["farhan", "meera", "john"]);
    expect(r.scholars.map((x) => x.id)).toEqual(["ajay"]);
  });
  it("shows nothing when no case was mended together", () => {
    expect(topPartners([p("a", "psychologist", 2, 0)])).toEqual({ psychologists: [], scholars: [] });
  });
});
