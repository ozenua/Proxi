/** Order-creation catalogue and helpers. Mirrors apps/api/src/orders/catalog.ts. */

export const GARMENT_CATEGORIES: Record<string, string[]> = {
  "Traditional wear": ["Agbada", "Senator wear", "Kaftan", "Iro and buba", "Dashiki"],
  "Dresses and gowns": ["Maxi dress", "Midi dress", "Evening gown"],
  Bridal: ["Wedding gown", "Reception dress"],
  Corporate: ["Two-piece suit", "Three-piece suit", "Blazer"],
  Casual: ["Shirt", "Trousers", "Skirt"],
  Other: [],
};

export const OCCASIONS = ["Wedding", "Engagement", "Birthday", "Owambe / party", "Corporate event", "Religious ceremony", "Everyday wear", "Other"];

export const MEASUREMENT_LABELS: Record<string, string> = {
  neck: "Neck",
  shoulder: "Shoulder",
  bust: "Bust / Chest",
  sleeve_length: "Sleeve length",
  armhole: "Armhole",
  bicep: "Bicep",
  wrist: "Wrist",
  waist: "Waist",
  hip: "Hip",
  top_length: "Top length",
  hip_depth: "Hip depth",
  trouser_waist: "Trouser waist",
  thigh: "Thigh",
  knee: "Knee",
  inseam: "Inseam",
  outseam: "Outseam",
  trouser_length: "Trouser length",
};

export const MEASUREMENT_GROUPS = [
  { region: "Upper body", fields: ["neck", "shoulder", "bust", "sleeve_length", "armhole", "bicep", "wrist"] },
  { region: "Torso", fields: ["waist", "hip", "top_length", "hip_depth"] },
  { region: "Lower body", fields: ["trouser_waist", "thigh", "knee", "inseam", "outseam", "trouser_length"] },
];

/** Plausible adult range in inches; outside it we ask the designer to check (never blocking). */
export const MEASUREMENT_RANGE_IN: Record<string, [number, number]> = {
  neck: [10, 24], shoulder: [11, 26], bust: [24, 65], sleeve_length: [5, 38], armhole: [10, 30], bicep: [7, 24], wrist: [4, 12],
  waist: [20, 65], hip: [26, 70], top_length: [12, 50], hip_depth: [5, 14],
  trouser_waist: [20, 65], thigh: [14, 40], knee: [10, 28], inseam: [20, 40], outseam: [28, 50], trouser_length: [28, 50],
};

/** Which measurements each garment type needs (amber "Missing", never blocking). */
const NEEDS: Record<string, string[]> = {
  Agbada: ["neck", "shoulder", "sleeve_length", "bust", "trouser_waist", "inseam", "trouser_length"],
  "Senator wear": ["neck", "shoulder", "sleeve_length", "bust", "top_length", "trouser_waist", "inseam"],
  Kaftan: ["neck", "shoulder", "bust", "sleeve_length", "top_length"],
  Dashiki: ["shoulder", "bust", "top_length"],
  "Iro and buba": ["bust", "waist", "hip", "hip_depth", "top_length"],
  "Maxi dress": ["bust", "waist", "hip", "shoulder"],
  "Midi dress": ["bust", "waist", "hip", "shoulder"],
  "Evening gown": ["bust", "waist", "hip", "shoulder"],
  "Wedding gown": ["bust", "waist", "hip", "shoulder"],
  "Reception dress": ["bust", "waist", "hip"],
  "Two-piece suit": ["neck", "shoulder", "bust", "sleeve_length", "waist", "trouser_waist", "inseam"],
  "Three-piece suit": ["neck", "shoulder", "bust", "sleeve_length", "waist", "trouser_waist", "inseam"],
  Blazer: ["shoulder", "bust", "sleeve_length", "waist"],
  Shirt: ["neck", "shoulder", "bust", "sleeve_length"],
  Trousers: ["trouser_waist", "hip", "inseam", "trouser_length"],
  Skirt: ["waist", "hip"],
};

export function neededFor(garments: Array<{ type: string; name: string }>) {
  const map = new Map<string, string>();
  for (const g of garments) for (const key of NEEDS[g.type] ?? []) if (!map.has(key)) map.set(key, g.type.toLowerCase());
  return map;
}

export const IN_TO_CM = 2.54;

export const FABRIC_SOURCES = [
  { value: "customer", title: "Provided by customer", body: "The customer brings the fabric" },
  { value: "designer", title: "Sourced by designer", body: "You buy it — add cost in Pricing" },
  { value: "stock", title: "Already available", body: "From your studio stock" },
  { value: "other", title: "Other", body: "Describe in notes" },
];
export const FABRIC_STATUSES = [
  { value: "not_sourced", label: "Not sourced", tone: "neutral" },
  { value: "sourcing", label: "Sourcing", tone: "info" },
  { value: "purchased", label: "Purchased", tone: "info" },
  { value: "received", label: "Received", tone: "success" },
  { value: "ready", label: "Ready for production", tone: "success" },
] as const;

export const DEFAULT_STAGES = [
  "Consultation",
  "Measurements",
  "Design confirmation",
  "Fabric sourcing",
  "Cutting",
  "Sewing and construction",
  "First fitting",
  "Adjustments",
  "Finishing and quality check",
  "Ready for collection",
];
export const STAGE_STATUS = {
  not_started: { label: "Not started", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  skipped: { label: "Skipped", tone: "neutral" },
} as const;
export type StageStatus = keyof typeof STAGE_STATUS;

export const PAYMENT_METHODS = ["Cash", "Bank transfer", "POS / card", "Mobile money", "Other"];
export const CURRENCY_CODES = ["NGN", "GHS", "KES", "ZAR", "USD", "GBP", "EUR"];

// ── Money (stored in minor units) ───────────────────────────────────────

export function currencySymbol(currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
}

export function formatMoney(minor: number | null | undefined, currency: string) {
  if (minor == null) return "—";
  return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: minor % 100 === 0 ? 0 : 2 }).format(minor / 100);
}

/** "830,000" → 83000000 (minor units). Empty → null. */
export function parseMoney(input: string): number | null {
  const clean = input.replace(/[^\d.]/g, "");
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/** 83000000 → "830,000" for an input field. */
export function moneyInput(minor: number | null | undefined) {
  if (minor == null) return "";
  const major = minor / 100;
  return new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(major);
}

/** Live formatting while typing: keeps digits and one decimal point, adds thousands separators. */
export function formatTyping(input: string) {
  const [whole, ...rest] = input.replace(/[^\d.]/g, "").split(".");
  const grouped = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return rest.length ? `${grouped}.${rest.join("").slice(0, 2)}` : grouped;
}

export function formatDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

// ── Draft shape (GET /orders/:id/draft) ─────────────────────────────────

export type Garment = {
  id: string | null;
  name: string;
  category: string;
  type: string;
  quantity: number;
  price: number | null;
  description: string | null;
};

export type MeasurementProfile = { id: string; version: number; values: Record<string, number>; unit: "in" | "cm"; notes: string | null; created_at: string };

export type OrderFile = {
  id: string;
  kind: "image" | "document";
  title: string;
  description: string | null;
  visibility: "customer" | "business";
  file_name: string;
  mime: string;
  size: number;
  version: number;
  garment_id: string | null;
  approval_requested: boolean;
  approval_status: string | null;
  url: string;
  updated_at: string;
};

export type Stage = { id?: string; name: string; status: StageStatus; expected_date: string | null; completed_at: string | null; visible: boolean; note: string | null };

export type Payment = { id?: string; amount: number; received_at: string | null; method: string; kind?: string; note: string | null };

export type PaymentSummary = { total: number | null; deposit_required: number | null; paid: number; balance: number | null; status: "unpaid" | "partially_paid" | "fully_paid" | "overpaid" };

export type DraftOrder = {
  id: string;
  reference: string;
  title: string | null;
  occasion: string | null;
  status: string;
  steps_done: number;
  steps_total: number;
  updated_at: string;
  customer: {
    id: string;
    first_name: string;
    last_name: string | null;
    email: string;
    phone: { dial: string; number: string } | null;
    whatsapp: { dial: string; number: string } | null;
    notes: string | null;
  };
  garments: Garment[];
  measurements: { mode: "now" | "existing" | "later" | null; visible: boolean; profile: MeasurementProfile | null; latest_profile: MeasurementProfile | null };
  files: OrderFile[];
  fabric: { source: string; type: string | null; colour: string | null; pattern: string | null; quantity: string | null; status: string | null; notes: string | null } | null;
  production: {
    production_start: string | null;
    first_fitting: string | null;
    final_fitting: string | null;
    expected_completion: string | null;
    collection_date: string | null;
    order_date: string | null;
    stages: Stage[];
  };
  pricing: { currency: string | null; deposit_due: string | null; payments: Payment[]; summary: PaymentSummary };
};

export const PAYMENT_STATUS = {
  unpaid: { label: "Unpaid", tone: "neutral" },
  partially_paid: { label: "Partially paid", tone: "info" },
  fully_paid: { label: "Fully paid", tone: "success" },
  overpaid: { label: "Overpaid", tone: "warning" },
} as const;

/** Steps in order; step 1 (customer) lives at /orders/new. */
export const FLOW_STEPS = [
  { slug: "customer", label: "Customer" },
  { slug: "details", label: "Order details" },
  { slug: "measurements", label: "Measurements" },
  { slug: "designs", label: "Designs & fabric" },
  { slug: "production", label: "Production" },
  { slug: "pricing", label: "Pricing" },
  { slug: "review", label: "Review" },
] as const;
export type StepSlug = (typeof FLOW_STEPS)[number]["slug"];

export function stepHref(orderId: string, slug: StepSlug) {
  return slug === "customer" ? `/orders/new?draft=${orderId}` : `/orders/${orderId}/${slug}`;
}

/** Where "Resume draft" should land: the first step not yet finished. */
export function resumeHref(order: { id: string; steps_done: number }) {
  const index = Math.min(Math.max(order.steps_done, 1), FLOW_STEPS.length - 1);
  return stepHref(order.id, FLOW_STEPS[index].slug);
}

export function fullName(c: { first_name: string; last_name: string | null }) {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}

export function possessive(name: string) {
  return name.endsWith("s") ? `${name}’` : `${name}’s`;
}

/** sessionStorage key for the customer link returned once at publish. */
export const LINK_KEY = (orderId: string) => `proxi.order-link.${orderId}`;
