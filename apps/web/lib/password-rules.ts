/** Mirrors apps/api/src/lib/password.ts. The backend remains authoritative. */
export const PASSWORD_RULES = [
  { id: "length", label: "8+ characters", test: (p: string) => p.length >= 8 },
  { id: "number", label: "A number", test: (p: string) => /\d/.test(p) },
  { id: "case", label: "Upper & lower case", test: (p: string) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { id: "symbol", label: "A symbol", test: (p: string) => /[^A-Za-z0-9]/.test(p) },
] as const;

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: "Weak" | "Fair" | "Good" | "Strong"; met: Record<string, boolean> };

export function passwordStrength(password: string): Strength {
  const met = Object.fromEntries(PASSWORD_RULES.map((r) => [r.id, r.test(password)]));
  const score = Object.values(met).filter(Boolean).length as Strength["score"];
  const label = score >= 4 ? "Strong" : score === 3 ? "Good" : score === 2 ? "Fair" : "Weak";
  return { score, label, met };
}

export const isStrongPassword = (p: string) => passwordStrength(p).score === 4;
