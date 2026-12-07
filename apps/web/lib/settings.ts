import type { IconName } from "@/components/ui/Icon";
import { CURRENCIES as SETUP_CURRENCIES, DATE_FORMATS as SETUP_DATE_FORMATS } from "./setup";

export type SectionKey = "account" | "business" | "preferences" | "notifications" | "portal" | "security";

/** Settings menu, in the design's order (Figma "Settings navigation"). */
export const SECTIONS: { key: SectionKey; label: string; icon: IconName; lead: string }[] = [
  { key: "account", label: "My account", icon: "user", lead: "Your personal login details." },
  { key: "business", label: "Business profile", icon: "shop", lead: "What customers see about your business." },
  { key: "preferences", label: "Workspace preferences", icon: "setting-4", lead: "Currency, dates and how orders look." },
  { key: "notifications", label: "Notifications", icon: "notification", lead: "What we tell you about, and where." },
  { key: "portal", label: "Customer portal", icon: "global", lead: "What customers see by default." },
  { key: "security", label: "Security", icon: "shield-tick", lead: "Password, devices and your account." },
];
export const sectionOf = (key: string | undefined) => SECTIONS.find((s) => s.key === key);

export type Phone = { dial: string; number: string } | null;

export type AccountSettings = {
  full_name: string;
  first_name: string;
  last_name: string;
  email: string;
  pending_email: string | null;
  phone: Phone;
  photo_url: string | null;
  member_since: string;
  status: "active";
};

export type BusinessSettings = {
  name: string;
  category: string | null;
  description: string | null;
  location: string | null;
  brand_color: string | null;
  logo_url: string | null;
  contact_email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  instagram: string | null;
  show_email: boolean;
  show_phone: boolean;
  show_address: boolean;
  show_website: boolean;
  show_instagram: boolean;
  updated_at: string;
};

export type Preferences = {
  currency: string;
  time_zone: string;
  date_format: string;
  time_format: "12h" | "24h";
  measurement_unit: "cm" | "in";
  reference_prefix: string;
  landing_page: "overview" | "orders" | "activity";
};

export type NotificationKey =
  | "customer_message"
  | "comments"
  | "design_approved"
  | "design_changes"
  | "order_created"
  | "production"
  | "fittings"
  | "alterations"
  | "payments"
  | "collection"
  | "delivery_issue"
  | "security";
export type NotificationPrefs = Record<NotificationKey, { in_app: boolean; email: boolean }>;
export type Notifications = { rows: { key: NotificationKey; group: string; label: string; locked: boolean }[]; prefs: NotificationPrefs };

export type PortalDefaults = {
  welcome: string | null;
  show_production: boolean;
  show_designs: boolean;
  show_fittings: boolean;
  show_payments: boolean;
  show_collection: boolean;
  show_measurements: boolean;
};

export type SecurityInfo = { email: string; email_verified: boolean; password_changed_at: string; active_orders: number; business_name: string };

export type SettingsData = {
  account: AccountSettings;
  business: BusinessSettings;
  preferences: Preferences;
  notifications: Notifications;
  portal: PortalDefaults;
  security: SecurityInfo;
};

export type Session = { id: string; device: string; kind: "desktop" | "mobile"; current: boolean; last_active_at: string; signed_in_at: string };

// ── Workspace preferences options ──────────────────────────────────────────

const SYMBOLS: Record<string, string> = { NGN: "₦", GHS: "₵", KES: "KSh", ZAR: "R", USD: "$", GBP: "£", EUR: "€" };
export const currencySymbol = (code: string) => SYMBOLS[code] ?? code;
export const CURRENCY_OPTIONS = SETUP_CURRENCIES.map((c) => {
  const [code, name] = c.label.split(" — ");
  return { value: c.value, label: `${code} (${currencySymbol(c.value)}) — ${name!.charAt(0)}${name!.slice(1).toLowerCase()}` };
});

/** "DD/MM/YYYY — 06/12/2026" using today's date as the sample. */
export function dateFormatOptions(now = new Date()) {
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yyyy = String(now.getFullYear());
  const sample: Record<string, string> = { "DD/MM/YYYY": `${dd}/${mm}/${yyyy}`, "MM/DD/YYYY": `${mm}/${dd}/${yyyy}`, "YYYY-MM-DD": `${yyyy}-${mm}-${dd}` };
  return SETUP_DATE_FORMATS.map((f) => ({ value: f.value, label: `${f.value} — ${sample[f.value]}` }));
}

export const TIME_FORMAT_OPTIONS = [
  { value: "12h", label: "12-hour — 2:30 PM" },
  { value: "24h", label: "24-hour — 14:30" },
];
export const UNIT_OPTIONS = [
  { value: "cm", label: "Centimetres (cm)" },
  { value: "in", label: "Inches (in)" },
];
export const LANDING_OPTIONS = [
  { value: "overview", label: "Overview" },
  { value: "orders", label: "Orders" },
  { value: "activity", label: "Activity" },
];

/** ORD, PRX and the business's own initials; plus whatever is saved now. */
export function referenceOptions(businessName: string, current: string) {
  const letters = businessName
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z]/g, "").charAt(0))
    .join("")
    .toUpperCase()
    .slice(0, 5);
  const prefixes = [...new Set(["ORD", "PRX", ...(letters.length >= 2 ? [letters] : []), current])];
  return prefixes.map((p) => ({ value: p, label: `${p}-0001` }));
}

export const DEFAULT_PREFERENCES: Preferences = {
  currency: "NGN",
  time_zone: "Africa/Lagos",
  date_format: "DD/MM/YYYY",
  time_format: "12h",
  measurement_unit: "cm",
  reference_prefix: "ORD",
  landing_page: "overview",
};

export const PORTAL_TOGGLES: { key: keyof Omit<PortalDefaults, "welcome">; label: string; hint: string }[] = [
  { key: "show_production", label: "Production progress", hint: "Stages and progress photos" },
  { key: "show_designs", label: "Design references", hint: "Sketches and approved versions" },
  { key: "show_fittings", label: "Fitting information", hint: "Dates, times and location" },
  { key: "show_payments", label: "Payment summary", hint: "Total, paid and outstanding" },
  { key: "show_collection", label: "Collection & delivery", hint: "Handover details" },
  { key: "show_measurements", label: "Measurements", hint: "Private unless you share them on an order" },
];

export const DEFAULT_WELCOME = "Hi {first name}, welcome to your order. Everything about your outfit lives here.";

// ── Formatting ─────────────────────────────────────────────────────────────

const LONG = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
export const longDate = (iso: string) => LONG.format(new Date(iso));

/** "Active now", "2 hours ago", "3 Dec". */
export function lastActive(iso: string, now = Date.now()) {
  const mins = Math.round((now - new Date(iso).getTime()) / 60000);
  if (mins < 5) return "Active now";
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return SHORT.format(new Date(iso));
}

/** "Saved just now", "Last saved 2 Dec". */
export function savedLabel(savedAt: number | null, updatedAt?: string) {
  if (savedAt && Date.now() - savedAt < 60_000) return "Saved just now";
  if (updatedAt) return `Last saved ${SHORT.format(new Date(updatedAt))}`;
  return "All changes saved";
}

/** Fired after a Settings save that changes what the header shows. */
export const SETTINGS_SAVED_EVENT = "proxi:settings-saved";
