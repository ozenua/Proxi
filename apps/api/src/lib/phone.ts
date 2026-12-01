import { z } from "zod";

/** Dialling codes offered by the international phone input (NG is the default). */
export const DIAL_CODES = {
  "+234": { country: "NG", nationalDigits: [10, 10] },
  "+233": { country: "GH", nationalDigits: [9, 9] },
  "+254": { country: "KE", nationalDigits: [9, 9] },
  "+27": { country: "ZA", nationalDigits: [9, 9] },
  "+44": { country: "GB", nationalDigits: [10, 10] },
  "+1": { country: "US", nationalDigits: [10, 10] },
} as const;
export type DialCode = keyof typeof DIAL_CODES;

/**
 * Optional international phone number: `{ dial: "+234", number: "0803 114 2290" }`.
 * Stored as "+234 8031142290" (dial code, space, national digits without the
 * trunk 0). Empty → null.
 */
export function phoneField(label: string) {
  return z
    .union([
      z.null(),
      z.object({
        dial: z.enum(Object.keys(DIAL_CODES) as [DialCode, ...DialCode[]], { error: "Choose a country code." }),
        number: z.string().max(32).default(""),
      }),
    ])
    .optional()
    .transform((value, ctx) => {
      if (!value) return null;
      let digits = value.number.replace(/\D/g, "");
      if (!digits) return null;
      if (/[^\d\s()+-]/.test(value.number)) {
        ctx.addIssue({ code: "custom", message: `Enter a valid ${label}.` });
        return z.NEVER;
      }
      if (digits.startsWith("0")) digits = digits.slice(1);
      const [min, max] = DIAL_CODES[value.dial].nationalDigits;
      if (digits.length < min) {
        ctx.addIssue({ code: "custom", message: `This ${label} looks incomplete.` });
        return z.NEVER;
      }
      if (digits.length > max) {
        ctx.addIssue({ code: "custom", message: `This ${label} has too many digits.` });
        return z.NEVER;
      }
      return `${value.dial} ${digits}`;
    });
}

/** Inverse of the stored form, for pre-filling the phone input. */
export function splitPhone(stored: string | null) {
  if (!stored) return null;
  const [dial, number = ""] = stored.split(" ");
  return { dial, number };
}
