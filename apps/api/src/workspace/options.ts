/** Allowed values for the onboarding "Complete setup" fields (Figma Section 1). */

export const BUSINESS_CATEGORIES = [
  "Fashion & tailoring",
  "Design & creative",
  "Construction & interiors",
  "Events & catering",
  "Consulting & services",
  "Manufacturing",
  "Other",
] as const;

export const CURRENCIES = ["NGN", "GHS", "KES", "ZAR", "USD", "GBP", "EUR"] as const;

export const DATE_FORMATS = ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"] as const;

export const SETUP_STATUS = ["pending", "completed", "skipped"] as const;
export type SetupStatus = (typeof SETUP_STATUS)[number];

const TIME_ZONES = new Set(Intl.supportedValuesOf("timeZone"));
// "UTC" is valid but not always listed by supportedValuesOf.
TIME_ZONES.add("UTC");

export function isTimeZone(value: string) {
  return TIME_ZONES.has(value);
}

export const LOGO = {
  MAX_BYTES: 2 * 1024 * 1024,
  /** SVG is deliberately excluded: it can carry script. */
  TYPES: ["image/png", "image/jpeg", "image/webp"] as const,
};
export type LogoType = (typeof LOGO.TYPES)[number];

/** Identify an image by its magic bytes; never trust the declared type alone. */
export function sniffImage(buf: Buffer): LogoType | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}
