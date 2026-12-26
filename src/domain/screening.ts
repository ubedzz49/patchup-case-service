export interface ScreeningAnswers {
  physicalHarm: boolean;
  threatsOrFear: boolean;
  dowryOrAbuse: boolean;
  selfHarm: boolean;
  courtOrPolice: boolean;
}

export type ScreeningResult = { ok: true } | { ok: false; reason: "safety" | "self_harm" | "legal" };

// any safety answer blocks; self-harm gets its own message with Tele-MANAS first; legal matters
// are not taken because Patch Up is not a legal mediation service
export function screen(a: ScreeningAnswers): ScreeningResult {
  if (a.selfHarm) return { ok: false, reason: "self_harm" };
  if (a.physicalHarm || a.threatsOrFear || a.dowryOrAbuse) return { ok: false, reason: "safety" };
  if (a.courtOrPolice) return { ok: false, reason: "legal" };
  return { ok: true };
}
