"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { KebabMenu } from "@/components/ui/Controls";
import { formatDate } from "@/lib/order-flow";
import { formatPhone, ORDER_STATUS_UI, timeAgo } from "@/lib/orders";
import { customerName, type CustomersPage } from "@/lib/workspace";
import { LoadError, useLoad } from "../ws";
import o from "../orders.module.css";
import s from "../workspace.module.css";
import { CustomerForm } from "./CustomerForm";

const SORTS = [
  { value: "recent", label: "Recently added" },
  { value: "name", label: "Name A–Z" },
  { value: "last_order", label: "Most recent order" },
  { value: "most_orders", label: "Most orders" },
];
const HAS_ORDERS = [
  { value: "", label: "All customers" },
  { value: "yes", label: "With orders" },
  { value: "no", label: "No orders yet" },
];
const RECENT_STATUS = [
  { value: "", label: "Any latest order" },
  { value: "active", label: "Latest order active" },
  { value: "completed", label: "Latest order completed" },
  { value: "draft", label: "Latest order draft" },
  { value: "archived", label: "Latest order archived" },
];

/**
 * Customers directory (PRD §16, WS-CUS-01). Search, filters, sort and page
 * live in the URL, so coming back from a profile restores the same list.
 * All filtering happens on the server.
 */
export function CustomersList() {
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? "recent";
  const hasOrders = params.get("has_orders") ?? "";
  const status = params.get("recent_order_status") ?? "";
  const archived = params.get("archived") === "only";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const highlight = params.get("new");

  const [search, setSearch] = useState(q);
  const [adding, setAdding] = useState(false);
  useEffect(() => setSearch(q), [q]);

  const query = new URLSearchParams({ sort, page: String(page), ...(q ? { q } : {}), ...(hasOrders ? { has_orders: hasOrders } : {}), ...(status ? { recent_order_status: status } : {}), ...(archived ? { archived: "only" } : {}) });
  const { data, error, reload } = useLoad<CustomersPage>(`/customers?${query}`);

  function href(next: Record<string, string | number | null>) {
    const p = new URLSearchParams(params.toString());
    p.delete("new");
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === "" || (k === "sort" && v === "recent") || (k === "page" && v === 1)) p.delete(k);
      else p.set(k, String(v));
    }
    if (!("page" in next)) p.delete("page");
    const str = p.toString();
    return str ? `/customers?${str}` : "/customers";
  }

  // Debounced search: typing updates the URL after a short pause.
  useEffect(() => {
    if (search.trim() === q) return;
    const t = setTimeout(() => router.replace(href({ q: search.trim() || null })), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const filtered = Boolean(hasOrders || status || archived);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div>
      <div className={o.pageHeader}>
        <div>
          <h1 className={o.pageTitle}>Customers</h1>
          <p className={o.pageMeta}>Keep customer details and their garment orders in one place.</p>
        </div>
        <Button onClick={() => setAdding(true)}>Add customer</Button>
      </div>

      <div className={s.filters} role="search">
        <label htmlFor="customer-search" className="visually-hidden">
          Search customers by name, email or phone
        </label>
        <input id="customer-search" type="search" className={s.searchInput} placeholder="Search name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
        <FilterSelect label="Orders" value={hasOrders} options={HAS_ORDERS} onChange={(v) => router.push(href({ has_orders: v || null }))} />
        <FilterSelect label="Latest order status" value={status} options={RECENT_STATUS} onChange={(v) => router.push(href({ recent_order_status: v || null }))} />
        <FilterSelect label="Sort" value={sort} options={SORTS} onChange={(v) => router.push(href({ sort: v }))} />
        <Link href={href({ archived: archived ? null : "only" })} className={s.link} style={{ fontSize: 14 }}>
          {archived ? "Show active customers" : "Show archived"}
        </Link>
      </div>

      {error ? (
        <LoadError title="We couldn’t load your customers" message={error.message} retry={reload} />
      ) : !data ? (
        <div className={o.skeleton} aria-busy="true" aria-label="Loading customers" />
      ) : data.customers.length === 0 ? (
        <div className={`${o.card} ${o.empty}`}>
          {q ? (
            <>
              <p className={o.emptyTitle}>No customers match “{q}”</p>
              <p className={o.emptyBody}>Check the spelling, or search by email or phone number instead.</p>
              <div className={s.row}>
                <ButtonLink href={href({ q: null })} variant="secondary">
                  Clear search
                </ButtonLink>
                <Button variant="ghost" onClick={() => setAdding(true)}>
                  Add a new customer
                </Button>
              </div>
            </>
          ) : filtered ? (
            <>
              <p className={o.emptyTitle}>{archived ? "No archived customers" : "No customers match these filters"}</p>
              <ButtonLink href="/customers" variant="secondary">
                Clear filters
              </ButtonLink>
            </>
          ) : (
            <>
              <p className={o.emptyTitle}>No customers yet</p>
              <p className={o.emptyBody}>Customers appear here when you add them to an order or create them directly.</p>
              <Button onClick={() => setAdding(true)}>Add customer</Button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className={`${o.tableWrap} ${s.tableDesktop}`}>
            <table className={o.table}>
              <caption className="visually-hidden">Customers{q ? `, matching ${q}` : ""}</caption>
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Phone</th>
                  <th scope="col">Orders</th>
                  <th scope="col">Latest order</th>
                  <th scope="col">Added</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.customers.map((c) => (
                  <tr key={c.id} className={highlight === c.id ? s.rowHighlight : undefined}>
                    <td>
                      <span className={o.customerCell}>
                        <Link href={`/customers/${c.id}`} className={o.orderLink}>
                          {customerName(c)}
                        </Link>
                        <span className={o.customerEmail}>{c.email}</span>
                      </span>
                    </td>
                    <td className={o.time}>{c.phone ? formatPhone(c.phone) : "—"}</td>
                    <td>
                      <Link href={`/customers/${c.id}?tab=orders`} className={s.link} aria-label={`${c.order_count} orders for ${customerName(c)}`}>
                        {c.order_count}
                      </Link>
                    </td>
                    <td>
                      {c.latest_order ? (
                        <span className={o.orderCell}>
                          <span className={s.row}>
                            <span className={o.reference}>{c.latest_order.reference}</span>
                            <Badge tone={ORDER_STATUS_UI[c.latest_order.status].tone}>{ORDER_STATUS_UI[c.latest_order.status].label}</Badge>
                          </span>
                          <span className={o.time}>{timeAgo(c.latest_order.created_at)}</span>
                        </span>
                      ) : (
                        <span className={o.time}>No orders</span>
                      )}
                    </td>
                    <td className={o.time}>{formatDate(c.created_at.slice(0, 10))}</td>
                    <td className={o.right}>
                      <KebabMenu
                        label={`Actions for ${customerName(c)}`}
                        items={[
                          { label: "Open profile", onSelect: () => router.push(`/customers/${c.id}`) },
                          { label: "Create order", onSelect: () => router.push(`/orders/new?customer=${c.id}`), disabled: Boolean(c.archived_at) },
                          { label: "Edit customer", onSelect: () => router.push(`/customers/${c.id}?edit=1`) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className={s.mobileCards} style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {data.customers.map((c) => (
              <li key={c.id}>
                <Link href={`/customers/${c.id}`} className={s.customerCard}>
                  <span className={s.rowBetween}>
                    <span className={s.listTitle}>{customerName(c)}</span>
                    <span className={s.small}>
                      {c.order_count} order{c.order_count === 1 ? "" : "s"}
                    </span>
                  </span>
                  <span className={`${s.small} ${s.truncate}`}>{[c.email, c.phone ? formatPhone(c.phone) : null].filter(Boolean).join(" · ")}</span>
                  {c.latest_order && (
                    <span className={s.row}>
                      <span className={s.small}>{c.latest_order.reference}</span>
                      <Badge tone={ORDER_STATUS_UI[c.latest_order.status].tone}>{ORDER_STATUS_UI[c.latest_order.status].label}</Badge>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <div className={o.pager}>
            <span>
              {(data.page - 1) * data.page_size + 1}–{(data.page - 1) * data.page_size + data.customers.length} of {data.total}
            </span>
            {pages > 1 && (
              <span className={o.pagerLinks}>
                {data.page > 1 && (
                  <ButtonLink href={href({ page: data.page - 1 })} variant="secondary" size="sm">
                    Previous
                  </ButtonLink>
                )}
                {data.page < pages && (
                  <ButtonLink href={href({ page: data.page + 1 })} variant="secondary" size="sm">
                    Next
                  </ButtonLink>
                )}
              </span>
            )}
          </div>
        </>
      )}

      <CustomerForm
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(c) => {
          setAdding(false);
          router.push(`/customers/${c.id}`);
        }}
      />
    </div>
  );
}

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void }) {
  const id = `filter-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <>
      <label htmlFor={id} className="visually-hidden">
        {label}
      </label>
      <select id={id} className={s.filterSelect} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </>
  );
}
