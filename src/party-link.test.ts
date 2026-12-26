import { describe, expect, it } from "vitest";
import { partyFromToken, partyToken } from "./app.js";

describe("party links", () => {
  process.env.INTERNAL_SERVICE_TOKEN = "test-token";
  const id = "6f1d2c3b-1111-4222-8333-944455556666";
  it("round-trips a party id", () => {
    expect(partyFromToken(partyToken(id))).toBe(id);
  });
  it("rejects a tampered link", () => {
    const t = partyToken(id);
    expect(partyFromToken(t.slice(0, -1) + (t.endsWith("a") ? "b" : "a"))).toBeNull();
    expect(partyFromToken("6f1d2c3b-1111-4222-8333-944455556667." + t.split(".")[1])).toBeNull();
    expect(partyFromToken("garbage")).toBeNull();
  });
});
