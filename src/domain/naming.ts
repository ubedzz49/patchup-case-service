import crypto from "node:crypto";

// every case has a short public code and a warm name built from the people's first names, so a
// family sees "Rashid & Sana: Mending What Matters" instead of a dispute topic

// Crockford-style alphabet: no 0/O, 1/I/L confusion when read over the phone
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export function caseCode(): string {
  const bytes = crypto.randomBytes(6);
  return "PU-" + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

// Ubed picked one line for every case: the people's names plus "Mending What Matters"
export const NAME_TEMPLATES = [(n: string) => `${n}: Mending What Matters`] as const;

export function firstName(full: string): string {
  const w = full.trim().split(/\s+/)[0] ?? "";
  return w ? w[0].toUpperCase() + w.slice(1) : "";
}

// "Rashid & Sana", "Rashid, Sana & Tariq"
export function joinNames(names: string[]): string {
  const n = [...new Set(names.map(firstName).filter(Boolean))];
  if (n.length <= 1) return n[0] ?? "Family";
  return `${n.slice(0, -1).join(", ")} & ${n[n.length - 1]}`;
}

// the same case always gets the same name (seeded by its id)
export function caseName(names: string[], seed: string): string {
  const i = crypto.createHash("sha256").update(seed).digest()[0] % NAME_TEMPLATES.length;
  return NAME_TEMPLATES[i](joinNames(names));
}
