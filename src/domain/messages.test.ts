import { describe, expect, it } from "vitest";
import { msg, siteLang, when } from "./messages.js";

describe("family messages", () => {
  it("fills names and links in the case's language", () => {
    expect(msg("hi", "invite_party", { owner: "Sana", link: "L" })).toBe("Patch Up: Sana आपसे एक शांत, सधी हुई बातचीत करना चाहते हैं, जिसमें एक प्रशिक्षित विशेषज्ञ साथ होंगे। पूरी जानकारी यहाँ देखें: L");
    expect(msg("ta", "n_deadline_t", { days: 7 })).toBe("இன்னும் 7 நாட்கள்");
  });
  it("falls back to English for languages the site doesn't speak yet", () => {
    expect(siteLang("bn")).toBe("en");
    expect(msg("bn", "n_active_t")).toBe("Your panel is ready");
    expect(msg(null, "soon")).toBe("soon");
  });
  it("leaves no placeholder unfilled", () => {
    for (const l of ["en", "hi", "ur", "ta", "te", "ml"]) {
      expect(msg(l, "sitting_scheduled", { case: "C", label: "L", when: "W", link: "K" })).not.toMatch(/\{\w+\}/);
    }
  });
  it("writes dates in the case's language, in India time", () => {
    const d = new Date("2026-12-28T12:30:00Z");
    expect(when(d, "en")).toMatch(/6:00\s?pm/i);
    expect(when(d, "hi")).not.toBe(when(d, "en"));
  });
});
