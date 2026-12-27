import { describe, expect, it } from "vitest";
import { caseCode, caseName, firstName, joinNames, NAME_TEMPLATES } from "./naming.js";

describe("caseCode", () => {
  it("is PU- plus six unambiguous characters, and varies", () => {
    const codes = new Set(Array.from({ length: 500 }, caseCode));
    for (const c of codes) expect(c).toMatch(/^PU-[2-9A-HJKMNP-TV-Z]{6}$/);
    expect(codes.size).toBe(500);
  });
});

describe("names", () => {
  it("uses first names only", () => {
    expect(firstName("rashid khan")).toBe("Rashid");
    expect(joinNames(["Rashid Khan", "Sana Khan"])).toBe("Rashid & Sana");
    expect(joinNames(["Rashid", "Sana", "Tariq Ali"])).toBe("Rashid, Sana & Tariq");
    expect(joinNames(["Asha", "Asha Rao"])).toBe("Asha");
  });
  it("is stable for a case and always warm", () => {
    const a = caseName(["Rashid Khan", "Sana Khan"], "case-1");
    expect(caseName(["Rashid Khan", "Sana Khan"], "case-1")).toBe(a);
    expect(a).toContain("Rashid & Sana");
    const all = NAME_TEMPLATES.map((t) => t("X & Y").toLowerCase());
    for (const s of all) expect(s).not.toMatch(/dispute|fight|conflict|problem|case/);
  });
});
