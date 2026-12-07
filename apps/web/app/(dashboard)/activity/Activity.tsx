"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import {
  ACTIVITY_READ_EVENT,
  CATEGORY_OPTIONS,
  CATEGORY_STYLE,
  customRangeLabel,
  dayGroup,
  itemTime,
  RANGES,
  rangeBounds,
  type ActivityItem,
  type ActivityPage,
  type DayGroup,
  type RangeValue,
} from "@/lib/activity";
import { api } from "@/lib/api";
import type { OrderSummary } from "@/lib/orders";
import { useDismiss } from "@/lib/useDismiss";
import type { CustomerRow } from "@/lib/workspace";
import { useErrorText } from "../ws";
import s from "./activity.module.css";

type Who = "anyone" | "me" | "customer";
type Filters = { q: string; category: string; who: Who; customer: string; order: string; range: RangeValue; from: string; to: string };
const DEFAULT_RANGE: RangeValue = "30d";
const WHO_LABEL: Record<Who, string> = { anyone: "Anyone", me: "Me", customer: "Customer actions" };

function readFilters(p: URLSearchParams): Filters {
  const range = (RANGES.find((r) => r.value === p.get("range"))?.value ?? DEFAULT_RANGE) as RangeValue;
  const who = (["me", "customer"].includes(p.get("who") ?? "") ? p.get("who") : "anyone") as Who;
  return {
    q: p.get("q") ?? "",
    category: CATEGORY_OPTIONS.some((c) => c.value === p.get("category")) ? p.get("category")! : "all",
    who,
    customer: p.get("customer") ?? "",
    order: p.get("order") ?? "",
    range,
    from: p.get("from") ?? "",
    to: p.get("to") ?? "",
  };
}

function toSearch(f: Filters) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.category !== "all") p.set("category", f.category);
  if (f.who !== "anyone") p.set("who", f.who);
  if (f.customer) p.set("customer", f.customer);
  if (f.order) p.set("order", f.order);
  if (f.range !== DEFAULT_RANGE) p.set("range", f.range);
  if (f.range === "custom") {
    if (f.from) p.set("from", f.from);
    if (f.to) p.set("to", f.to);
  }
  return p.toString();
}

/** Activity (dev notes §6; Figma "Activity — …" frames). */
export function Activity() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => readFilters(new URLSearchParams(params.toString())), [params]);
  const errorText = useErrorText();
  const toast = useToast();

  const [page, setPage] = useState<ActivityPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const [search, setSearch] = useState(filters.q);
  const [panel, setPanel] = useState(false);
  // Names for chips, learned from the pickers and the feed.
  const [labels, setLabels] = useState<{ customers: Record<string, string>; orders: Record<string, string> }>({ customers: {}, orders: {} });

  const apply = useCallback(
    (next: Partial<Filters>) => {
      const q = toSearch({ ...filters, ...next });
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    },
    [router, pathname, filters],
  );

  // Search: type freely, the URL follows after a short pause.
  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    if (search.trim() === filters.q) return;
    const t = setTimeout(() => apply({ q: search.trim() }), 300);
    return () => clearTimeout(t);
  }, [search, filters.q, apply]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.category !== "all") p.set("category", filters.category);
    if (filters.who !== "anyone") p.set("who", filters.who);
    if (filters.customer) p.set("customer_id", filters.customer);
    if (filters.order) p.set("order_id", filters.order);
    const b = rangeBounds(filters.range, filters.from, filters.to);
    if (b.from) p.set("from", b.from);
    if (b.to) p.set("to", b.to);
    return p.toString();
  }, [filters]);

  const load = useCallback(async () => {
    setError(null);
    setPage(null);
    try {
      const data = await api<ActivityPage>(`/activity?${query}`);
      setPage(data);
      learn(data.events);
    } catch (err) {
      setError(errorText(err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, errorText]);
  useEffect(() => void load(), [load]);

  function learn(events: ActivityItem[]) {
    setLabels((l) => {
      const customers = { ...l.customers };
      const orders = { ...l.orders };
      for (const e of events) {
        if (e.customer?.id && e.customer.name) customers[e.customer.id] = e.customer.name;
        if (e.order?.id && e.order.reference) orders[e.order.id] = e.order.reference;
      }
      return { customers, orders };
    });
  }

  async function loadMore() {
    if (!page?.events.length) return;
    setMore(true);
    setMoreError(null);
    try {
      const before = page.events[page.events.length - 1]!.created_at;
      const next = await api<ActivityPage>(`/activity?${query}${query ? "&" : ""}before=${encodeURIComponent(before)}`);
      setPage((p) => (p ? { ...p, events: [...p.events, ...next.events.filter((e) => !p.events.some((x) => x.id === e.id))], has_more: next.has_more, unread: next.unread } : p));
      learn(next.events);
    } catch (err) {
      setMoreError(errorText(err));
    } finally {
      setMore(false);
    }
  }

  const announce = () => window.dispatchEvent(new Event(ACTIVITY_READ_EVENT));

  function markRead(item: ActivityItem) {
    if (item.read) return;
    setPage((p) => (p ? { ...p, unread: Math.max(0, p.unread - 1), events: p.events.map((e) => (e.id === item.id ? { ...e, read: true } : e)) } : p));
    void api(`/activity/${item.id}/read`, { body: {} })
      .then(announce)
      .catch(() => undefined); // best-effort; it stays unread next time
  }

  async function markAll() {
    setMarking(true);
    try {
      await api("/activity/read-all", { body: {} });
      setPage((p) => (p ? { ...p, unread: 0, events: p.events.map((e) => ({ ...e, read: true })) } : p));
      announce();
      toast("All activity marked as read");
    } catch (err) {
      toast(errorText(err));
    } finally {
      setMarking(false);
    }
  }

  const hasFilters = filters.category !== "all" || filters.who !== "anyone" || Boolean(filters.customer) || Boolean(filters.order) || filters.range === "custom";
  const rangeLabel = filters.range === "custom" ? customRangeLabel(filters.from, filters.to) : RANGES.find((r) => r.value === filters.range)!.label;
  const brandNew = page && !page.events.length && !filters.q && !hasFilters && filters.range === "all";

  const chips: { key: string; label: string; clear: Partial<Filters> }[] = [];
  if (filters.category !== "all") chips.push({ key: "category", label: CATEGORY_OPTIONS.find((c) => c.value === filters.category)!.label, clear: { category: "all" } });
  if (filters.who !== "anyone") chips.push({ key: "who", label: WHO_LABEL[filters.who], clear: { who: "anyone" } });
  if (filters.customer) chips.push({ key: "customer", label: labels.customers[filters.customer] ?? "Customer", clear: { customer: "" } });
  if (filters.order) chips.push({ key: "order", label: labels.orders[filters.order] ?? "Order", clear: { order: "" } });
  if (filters.range === "custom") chips.push({ key: "range", label: rangeLabel, clear: { range: DEFAULT_RANGE, from: "", to: "" } });
  const clearAll = () => apply({ category: "all", who: "anyone", customer: "", order: "", ...(filters.range === "custom" ? { range: DEFAULT_RANGE, from: "", to: "" } : {}) });

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.heading}>
          <h1 className={s.title}>Activity</h1>
          <p className={s.lead}>Keep up with what’s happening across your workspace.</p>
        </div>
        <label className={s.control}>
          <Icon name="calendar" size={18} className={s.muted} />
          <span className="visually-hidden">Date range</span>
          <select
            className={s.nativeSelect}
            aria-label="Date range"
            value={filters.range}
            onChange={(e) => {
              const range = e.target.value as RangeValue;
              if (range === "custom") setPanel(true);
              else apply({ range, from: "", to: "" });
            }}
          >
            {RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.value === "custom" && filters.range === "custom" ? rangeLabel : r.label}
              </option>
            ))}
          </select>
          <Icon name="arrow-down" size={16} className={s.subtle} />
        </label>
        {!brandNew && (
          <Button type="button" variant="secondary" size="sm" onClick={() => void markAll()} loading={marking} loadingLabel="Marking…" disabled={!page || page.unread === 0}>
            Mark all as read
          </Button>
        )}
      </header>

      {!brandNew && !error && (
        <section className={s.metrics} aria-label="Summary">
          {page ? (
            <>
              <Metric label="Total activity" value={page.summary.total} hint={rangeLabel} />
              <Metric label="Customer interactions" value={page.summary.customer_interactions} hint="Messages, comments, approvals & requests" />
              <Metric label="Order updates" value={page.summary.order_updates} hint="Order and production changes" />
            </>
          ) : (
            [0, 1, 2].map((i) => <span key={i} className={`${s.metric} ${s.metricSkeleton}`} aria-hidden="true" />)
          )}
        </section>
      )}

      {!brandNew && (
        <div className={s.toolbar}>
          <label className={`${s.control} ${s.search}`}>
            <Icon name="search-normal" size={18} className={s.subtle} />
            <span className="visually-hidden">Search activity</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by customer, order or event" autoComplete="off" />
          </label>
          <label className={s.control}>
            <span className="visually-hidden">Category</span>
            <select className={s.nativeSelect} aria-label="Category" value={filters.category} onChange={(e) => apply({ category: e.target.value })}>
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <Icon name="arrow-down" size={16} className={s.subtle} />
          </label>
          <FiltersPanel
            open={panel}
            setOpen={setPanel}
            filters={filters}
            count={chips.filter((c) => c.key !== "category").length}
            onApply={(next) => {
              apply(next);
              setPanel(false);
            }}
            onLabels={(customers, orders) => setLabels((l) => ({ customers: { ...l.customers, ...customers }, orders: { ...l.orders, ...orders } }))}
          />
        </div>
      )}

      {(chips.length > 0 || filters.q) && (
        <div className={s.chips} aria-label="Applied filters">
          <span className={s.chipsLabel}>Showing:</span>
          {filters.q && <Chip label={`“${filters.q}”`} onRemove={() => apply({ q: "" })} />}
          {chips.map((c) => (
            <Chip key={c.key} label={c.label} onRemove={() => apply(c.clear)} />
          ))}
          <button type="button" className={s.clearAll} onClick={() => (setSearch(""), apply({ q: "", category: "all", who: "anyone", customer: "", order: "", ...(filters.range === "custom" ? { range: DEFAULT_RANGE, from: "", to: "" } : {}) }))}>
            Clear filters
          </button>
        </div>
      )}

      {error ? (
        <State icon="activity" title="We couldn’t load your activity" body="Something went wrong while retrieving your workspace activity." action={<Button variant="secondary" onClick={() => void load()}>Retry</Button>} live />
      ) : !page ? (
        <div className={s.timeline} aria-busy="true" aria-label="Loading activity">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={s.skeletonRow}>
              <span className={s.skelIcon} />
              <span className={s.skelLines}>
                <span />
                <span />
                <span />
              </span>
            </div>
          ))}
        </div>
      ) : page.events.length === 0 ? (
        brandNew ? (
          <State icon="activity" title="Nothing happening just yet" body="Your workspace activity will appear here as you create orders, share designs and collaborate with customers." action={<ButtonLink href="/orders/new">Create an order</ButtonLink>} />
        ) : filters.q ? (
          <State icon="search-normal" title={`No results for “${filters.q}”`} body="Try a customer’s name, an order reference or a different word." action={<Button variant="secondary" onClick={() => (setSearch(""), apply({ q: "" }))}>Clear search</Button>} />
        ) : hasFilters ? (
          <State icon="filter" title="No activity matches these filters" body="Try removing a filter or choosing a longer date range." action={<Button variant="secondary" onClick={clearAll}>Clear filters</Button>} />
        ) : (
          <State icon="calendar" title={`Nothing in ${rangeLabel.toLowerCase()}`} body="Activity from earlier is still here." action={<Button variant="secondary" onClick={() => apply({ range: "all" })}>Show all time</Button>} />
        )
      ) : (
        <>
          <Timeline items={page.events} onOpen={markRead} />
          {page.has_more && (
            <div className={s.more}>
              {moreError && (
                <p className={s.moreError} role="alert">
                  {moreError}
                </p>
              )}
              <Button variant="secondary" onClick={() => void loadMore()} loading={more} loadingLabel="Loading…">
                Show older activity
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className={s.metric}>
      <span className={s.metricLabel}>{label}</span>
      <span className={s.metricValue}>{value.toLocaleString()}</span>
      <span className={s.metricHint}>{hint}</span>
    </div>
  );
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className={s.chip}>
      {label}
      <button type="button" className={s.chipRemove} onClick={onRemove} aria-label={`Remove filter: ${label}`}>
        ×
      </button>
    </span>
  );
}

function State({ icon, title, body, action, live }: { icon: Parameters<typeof Icon>[0]["name"]; title: string; body: string; action?: ReactNode; live?: boolean }) {
  return (
    <div className={s.state} role={live ? "alert" : undefined}>
      <span className={s.stateIcon}>
        <Icon name={icon} size={28} />
      </span>
      <h2 className={s.stateTitle}>{title}</h2>
      <p className={s.stateBody}>{body}</p>
      {action}
    </div>
  );
}

const GROUPS: DayGroup[] = ["Today", "Yesterday", "This week", "Earlier"];

function Timeline({ items, onOpen }: { items: ActivityItem[]; onOpen: (item: ActivityItem) => void }) {
  const now = new Date();
  const groups = GROUPS.map((g) => ({ g, items: items.filter((i) => dayGroup(i.created_at, now) === g) })).filter((x) => x.items.length);
  return (
    <div className={s.timeline}>
      {groups.map(({ g, items }) => (
        <section key={g} aria-labelledby={`group-${g}`}>
          <h2 id={`group-${g}`} className={s.group}>
            {g}
          </h2>
          <ul className={s.list}>
            {items.map((item) => (
              <Row key={item.id} item={item} now={now} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({ item, now, onOpen }: { item: ActivityItem; now: Date; onOpen: (item: ActivityItem) => void }) {
  const style = CATEGORY_STYLE[item.category];
  const who = item.actor.type === "customer" || item.actor.is_me ? item.actor.name : (item.customer?.name ?? item.actor.name);
  const badge = item.order?.state === "archived" ? "Archived" : item.order?.state === "removed" ? "Removed" : item.order?.state === "draft" ? "Draft" : item.customer?.archived && !item.order ? "Archived" : null;
  return (
    <li className={`${s.item} ${item.read ? "" : s.unread}`}>
      <span className={s.itemIcon} style={{ background: style.bg, color: style.fg }}>
        <Icon name={style.icon} size={20} />
      </span>
      <div className={s.itemBody}>
        <p className={s.itemTitle}>
          {item.title}
          {badge && (
            <span className={s.badge}>
              <span className={s.badgeDot} aria-hidden="true" />
              {badge}
            </span>
          )}
          {!item.read && <span className="visually-hidden"> (unread)</span>}
        </p>
        <p className={s.itemText}>{item.description}</p>
        <p className={s.meta}>
          {item.order?.reference && (
            <>
              <span className={s.metaRef}>{item.order.reference}</span>
              <span className={s.metaSep} aria-hidden="true">
                ·
              </span>
            </>
          )}
          <span>{who}</span>
          <span className={s.metaSep} aria-hidden="true">
            ·
          </span>
          <time dateTime={item.created_at}>{itemTime(item.created_at, now)}</time>
        </p>
      </div>
      <div className={s.itemSide}>
        <span className={s.dot} aria-hidden="true" />
        {item.action ? (
          <Link href={item.action.href} className={s.action} onClick={() => onOpen(item)}>
            {item.action.label}
            <Icon name="arrow-right" size={14} />
          </Link>
        ) : (
          !item.read && (
            <button type="button" className={s.action} onClick={() => onOpen(item)}>
              Mark as read
            </button>
          )
        )}
      </div>
    </li>
  );
}

/** "Filters" button + panel (popover on desktop, bottom sheet on mobile). Changes apply together. */
function FiltersPanel({
  open,
  setOpen,
  filters,
  count,
  onApply,
  onLabels,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  filters: Filters;
  count: number;
  onApply: (next: Partial<Filters>) => void;
  onLabels: (customers: Record<string, string>, orders: Record<string, string>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), [setOpen]);
  useDismiss(open, close, ref);
  const [draft, setDraft] = useState({ who: filters.who, customer: filters.customer, order: filters.order, from: filters.from, to: filters.to });
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null);
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft({ who: filters.who, customer: filters.customer, order: filters.order, from: filters.range === "custom" ? filters.from : "", to: filters.range === "custom" ? filters.to : "" });
    if (!customers)
      void api<{ customers: CustomerRow[] }>("/customers?limit=100&sort=name")
        .then((r) => {
          setCustomers(r.customers);
          onLabels(Object.fromEntries(r.customers.map((c) => [c.id, `${c.first_name} ${c.last_name ?? ""}`.trim()])), {});
        })
        .catch(() => setCustomers([]));
    if (!orders)
      void api<{ orders: OrderSummary[] }>("/orders")
        .then((r) => {
          setOrders(r.orders);
          onLabels({}, Object.fromEntries(r.orders.map((o) => [o.id, o.reference])));
        })
        .catch(() => setOrders([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const visibleOrders = (orders ?? []).filter((o) => o.status !== "draft" && (!draft.customer || o.customer.id === draft.customer));
  const invalidRange = Boolean(draft.from && draft.to && draft.from > draft.to);

  return (
    <div ref={ref} className={s.filtersWrap}>
      <button type="button" className={`${s.control} ${s.filtersButton}`} aria-expanded={open} aria-controls="activity-filters" onClick={() => setOpen(!open)}>
        <Icon name="filter" size={18} className={s.muted} />
        Filters
        {count > 0 && <span className={s.count}>{count}</span>}
      </button>
      {open && (
        <>
          <div className={s.backdrop} aria-hidden="true" onClick={close} />
          <div id="activity-filters" className={s.panel} role="dialog" aria-label="Filters">
            <h2 className={s.panelTitle}>Filters</h2>
            <Field label="Who">
              <select className={s.field} aria-label="Who" value={draft.who} onChange={(e) => setDraft({ ...draft, who: e.target.value as Who })}>
                <option value="anyone">Anyone</option>
                <option value="me">Me</option>
                <option value="customer">Customer actions</option>
              </select>
            </Field>
            <Field label="Customer">
              <select className={s.field} aria-label="Customer" value={draft.customer} onChange={(e) => setDraft({ ...draft, customer: e.target.value, order: "" })} disabled={!customers}>
                <option value="">{customers ? "Any customer" : "Loading…"}</option>
                {(customers ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${c.first_name} ${c.last_name ?? ""}`.trim()}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Order">
              <select className={s.field} aria-label="Order" value={draft.order} onChange={(e) => setDraft({ ...draft, order: e.target.value })} disabled={!orders}>
                <option value="">{orders ? "Any order" : "Loading…"}</option>
                {visibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.reference} · {o.title || "Untitled order"}
                  </option>
                ))}
              </select>
            </Field>
            <fieldset className={s.fieldset}>
              <legend className={s.fieldLabel}>Date range</legend>
              <div className={s.dates}>
                <label>
                  From
                  <input type="date" className={s.field} value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
                </label>
                <label>
                  To
                  <input type="date" className={s.field} value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
                </label>
              </div>
              {invalidRange && (
                <p className={s.fieldError} role="alert">
                  The start date is after the end date.
                </p>
              )}
            </fieldset>
            <div className={s.panelActions}>
              <Button variant="ghost" size="sm" type="button" onClick={() => setDraft({ who: "anyone", customer: "", order: "", from: "", to: "" })}>
                Clear
              </Button>
              <Button
                size="sm"
                type="button"
                disabled={invalidRange}
                onClick={() =>
                  onApply({
                    who: draft.who,
                    customer: draft.customer,
                    order: draft.order,
                    ...(draft.from || draft.to ? { range: "custom" as const, from: draft.from, to: draft.to } : filters.range === "custom" ? { range: DEFAULT_RANGE, from: "", to: "" } : {}),
                  })
                }
              >
                Apply filters
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={s.fieldRow}>
      <span className={s.fieldLabel}>{label}</span>
      {children}
    </label>
  );
}
