import type { IconName } from "@/components/ui/Icon";

export type ActivityCategory = "orders" | "customers" | "designs" | "production" | "messages" | "fittings" | "payments" | "collection" | "workspace";

export type ActivityItem = {
  id: string;
  type: string;
  category: ActivityCategory;
  title: string;
  description: string;
  actor: { type: "user" | "customer" | "system" | "anonymous"; name: string; is_me: boolean };
  order: { id: string | null; reference: string | null; title: string | null; state: "active" | "draft" | "archived" | "removed" | null } | null;
  customer: { id: string | null; name: string | null; archived: boolean } | null;
  action: { label: string; href: string } | null;
  read: boolean;
  created_at: string;
};

export type ActivityPage = {
  events: ActivityItem[];
  has_more: boolean;
  summary: { total: number; customer_interactions: number; order_updates: number };
  unread: number;
};

/** Category dropdown, in the order the design lists them. */
export const CATEGORY_OPTIONS: { value: "all" | ActivityCategory; label: string }[] = [
  { value: "all", label: "All activity" },
  { value: "orders", label: "Orders" },
  { value: "customers", label: "Customers" },
  { value: "designs", label: "Designs" },
  { value: "production", label: "Production" },
  { value: "messages", label: "Messages" },
  { value: "fittings", label: "Fittings & Alterations" },
  { value: "payments", label: "Payments" },
  { value: "collection", label: "Collection & Delivery" },
  { value: "workspace", label: "Workspace" },
];

/** Icon and tint per category (Figma "Activity item"). */
export const CATEGORY_STYLE: Record<ActivityCategory, { icon: IconName; bg: string; fg: string }> = {
  designs: { icon: "brush", bg: "#f3eefb", fg: "#7a4bc2" },
  messages: { icon: "message-text", bg: "#eef2fc", fg: "#3256c9" },
  production: { icon: "scissor", bg: "#fdf3e7", fg: "#a15c00" },
  payments: { icon: "wallet", bg: "#e9f6ee", fg: "#1f7a45" },
  fittings: { icon: "ruler", bg: "#fceeee", fg: "#c9353a" },
  collection: { icon: "truck", bg: "#eef2fc", fg: "#3256c9" },
  customers: { icon: "people", bg: "#f2f2f2", fg: "#111111" },
  orders: { icon: "bag-2", bg: "#f2f2f2", fg: "#111111" },
  workspace: { icon: "setting-2", bg: "#f2f2f2", fg: "#666666" },
};

export const RANGES = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom range" },
] as const;
export type RangeValue = (typeof RANGES)[number]["value"];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** "2026-12-01" → local midnight. */
export const parseDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
};
export const dayValue = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The browser's own day boundaries, so "Today" is the designer's today. */
export function rangeBounds(range: RangeValue, from?: string | null, to?: string | null, now = new Date()): { from?: string; to?: string } {
  const today = startOfDay(now);
  switch (range) {
    case "today":
      return { from: today.toISOString() };
    case "7d":
      return { from: addDays(today, -6).toISOString() };
    case "30d":
      return { from: addDays(today, -29).toISOString() };
    case "90d":
      return { from: addDays(today, -89).toISOString() };
    case "custom":
      return { ...(from ? { from: parseDay(from).toISOString() } : {}), ...(to ? { to: addDays(parseDay(to), 1).toISOString() } : {}) };
    default:
      return {};
  }
}

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
export function customRangeLabel(from?: string | null, to?: string | null) {
  if (from && to) return `${SHORT.format(parseDay(from))} – ${SHORT.format(parseDay(to))}`;
  if (from) return `From ${SHORT.format(parseDay(from))}`;
  if (to) return `Until ${SHORT.format(parseDay(to))}`;
  return "Custom range";
}

export type DayGroup = "Today" | "Yesterday" | "This week" | "Earlier";
export function dayGroup(iso: string, now = new Date()): DayGroup {
  const day = startOfDay(new Date(iso)).getTime();
  const today = startOfDay(now);
  if (day >= today.getTime()) return "Today";
  if (day >= addDays(today, -1).getTime()) return "Yesterday";
  if (day >= addDays(today, -6).getTime()) return "This week";
  return "Earlier";
}

const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const DATE_YEAR = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** "10:42 AM", "Wed, 2 Dec · 4:12 PM", "18 Nov · 2:15 PM" (Figma timeline). */
export function itemTime(iso: string, now = new Date()) {
  const d = new Date(iso);
  const group = dayGroup(iso, now);
  const time = TIME.format(d);
  if (group === "Today" || group === "Yesterday") return time;
  if (group === "This week") return `${WEEKDAY.format(d).replace(/^(\w+) /, "$1, ")} · ${time}`;
  return `${(d.getFullYear() === now.getFullYear() ? DATE : DATE_YEAR).format(d)} · ${time}`;
}

/** Lets the header's notification badge refresh after reads happen on the page. */
export const ACTIVITY_READ_EVENT = "proxi:activity-read";
