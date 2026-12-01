/**
 * Fixed option lists for order creation (Figma ORD-02 … ORD-06 notes).
 * The web app keeps a mirror in apps/web/lib/order-catalog.ts.
 */

export const GARMENT_CATEGORIES: Record<string, string[]> = {
  "Traditional wear": ["Agbada", "Senator wear", "Kaftan", "Iro and buba", "Dashiki"],
  "Dresses and gowns": ["Maxi dress", "Midi dress", "Evening gown"],
  Bridal: ["Wedding gown", "Reception dress"],
  Corporate: ["Two-piece suit", "Three-piece suit", "Blazer"],
  Casual: ["Shirt", "Trousers", "Skirt"],
  Other: [],
};

export const OCCASIONS = ["Wedding", "Engagement", "Birthday", "Owambe / party", "Corporate event", "Religious ceremony", "Everyday wear", "Other"];

/** Measurement fields by body region. Values are stored in centimetres. */
export const MEASUREMENT_GROUPS = [
  { region: "Upper body", fields: ["neck", "shoulder", "bust", "sleeve_length", "armhole", "bicep", "wrist"] },
  { region: "Torso", fields: ["waist", "hip", "top_length", "hip_depth"] },
  { region: "Lower body", fields: ["trouser_waist", "thigh", "knee", "inseam", "outseam", "trouser_length"] },
] as const;
export const MEASUREMENT_KEYS = MEASUREMENT_GROUPS.flatMap((g) => g.fields) as string[];

/** Hard limits (cm): outside these the value can't be right at all. */
export const MEASUREMENT_HARD_RANGE = { min: 1, max: 500 };

export const FABRIC_SOURCES = ["customer", "designer", "stock", "other"] as const;
export const FABRIC_STATUSES = ["not_sourced", "sourcing", "purchased", "received", "ready"] as const;

export const STAGE_STATUSES = ["not_started", "in_progress", "completed", "on_hold", "skipped"] as const;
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

export const PAYMENT_METHODS = ["Cash", "Bank transfer", "POS / card", "Mobile money", "Other"];
export const CURRENCIES = ["NGN", "GHS", "KES", "ZAR", "USD", "GBP", "EUR"] as const;

export const ORDER_FILE = {
  MAX_BYTES: 10 * 1024 * 1024,
  TYPES: ["image/png", "image/jpeg", "image/webp", "application/pdf"] as const,
};
