import type { SetupStatus } from "./api";

/** Mirrors apps/api/src/workspace/options.ts. */
export const BUSINESS_CATEGORIES = [
  "Fashion & tailoring",
  "Design & creative",
  "Construction & interiors",
  "Events & catering",
  "Consulting & services",
  "Manufacturing",
  "Other",
];

export const CURRENCIES = [
  { value: "NGN", label: "NGN — Nigerian Naira" },
  { value: "GHS", label: "GHS — Ghanaian Cedi" },
  { value: "KES", label: "KES — Kenyan Shilling" },
  { value: "ZAR", label: "ZAR — South African Rand" },
  { value: "USD", label: "USD — US Dollar" },
  { value: "GBP", label: "GBP — British Pound" },
  { value: "EUR", label: "EUR — Euro" },
];

/** A short list covering Proxi's launch markets; the API accepts any IANA zone. */
const TIME_ZONE_IDS = [
  "Africa/Lagos",
  "Africa/Accra",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "Africa/Cairo",
  "Africa/Casablanca",
  "Europe/London",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "America/Toronto",
  "Asia/Dubai",
  "UTC",
];

function gmtOffset(timeZone: string) {
  try {
    const part = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName");
    return part?.value ?? "";
  } catch {
    return "";
  }
}

export function timeZoneOptions(current?: string) {
  const ids = current && !TIME_ZONE_IDS.includes(current) ? [current, ...TIME_ZONE_IDS] : TIME_ZONE_IDS;
  return ids.map((id) => {
    const offset = gmtOffset(id);
    return { value: id, label: offset && id !== "UTC" ? `${id} (${offset})` : id };
  });
}

export const DATE_FORMATS = [
  { value: "DD/MM/YYYY", label: "DD/MM/YYYY" },
  { value: "MM/DD/YYYY", label: "MM/DD/YYYY" },
  { value: "YYYY-MM-DD", label: "YYYY-MM-DD" },
];

/** Brand colour presets from the Figma swatches (base colour of each gradient). */
export const BRAND_SWATCHES = [
  { value: "#12B800", label: "Green", gradient: "linear-gradient(135deg, #31FE1A, #12B800)" },
  { value: "#B80000", label: "Red", gradient: "linear-gradient(135deg, #FE1A1A, #B80000)" },
  { value: "#F17C00", label: "Orange", gradient: "linear-gradient(135deg, #FFB53E, #F17C00)" },
  { value: "#1A6AFE", label: "Blue", gradient: "linear-gradient(135deg, #4CC6FF, #1A6AFE)" },
  { value: "#111111", label: "Black", gradient: "linear-gradient(135deg, #292D32, #111111)" },
  { value: "#4D00B8", label: "Purple", gradient: "linear-gradient(135deg, #F71AFE, #4D00B8)" },
];

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

export type StepKey = "business_profile" | "brand_identity" | "preferences";

export type SetupState = {
  status: SetupStatus;
  steps: Record<StepKey, boolean>;
  business: {
    name: string;
    category: string | null;
    description: string | null;
    phone: string | null;
    website: string | null;
    display_name: string | null;
    brand_color: string | null;
    logo: { name: string | null; size: number | null; type: string; url: string } | null;
    currency: string;
    time_zone: string;
    date_format: string;
  };
};

export const SETUP_STEPS = [
  { key: "business_profile", href: "/setup/business", title: "Business profile", description: "Business category, description and contact information." },
  { key: "brand_identity", href: "/setup/brand", title: "Brand identity", description: "Upload business logo and customize customer-facing identity." },
  { key: "preferences", href: "/setup/preferences", title: "Workspace preferences", description: "Currency, time zone and date format." },
  { key: "ready", href: "/setup/done", title: "Ready to go", description: "Create your first customer project." },
] as const;

export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "P").slice(0, 2)).toUpperCase();
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
