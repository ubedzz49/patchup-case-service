// "Resolved together": which experts have mended family cases side by side. Only finished cases
// count (open cases stay out of both numbers), only as numbers, never case names or details.

// finished cases where the panel really worked together. A case closed because the other side never
// joined, or for a conduct breach, says nothing about how two experts work as a team
export const TOGETHER_OUTCOMES = ["resolved", "partly", "unresolved", "expired"];
export const MENDED_OUTCOMES = ["resolved", "partly"];

export interface Partner {
  id: string;
  name: string;
  kind: "psychologist" | "scholar";
  cases: number; // finished cases on the same panel
  mended: number; // of those, fully or partly mended
}

// most mended first, then the better rate, then more cases; a partner shows only with at least one
// mended case, so a profile shows up to three of each kind, or fewer, or nothing at all
export function topPartners(rows: Partner[], perKind = 3): { psychologists: Partner[]; scholars: Partner[] } {
  const ranked = rows
    .filter((r) => r.mended >= 1)
    .sort((a, b) => b.mended - a.mended || b.mended / b.cases - a.mended / a.cases || b.cases - a.cases || a.name.localeCompare(b.name));
  return {
    psychologists: ranked.filter((r) => r.kind === "psychologist").slice(0, perKind),
    scholars: ranked.filter((r) => r.kind === "scholar").slice(0, perKind),
  };
}
