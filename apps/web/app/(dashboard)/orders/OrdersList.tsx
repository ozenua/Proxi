"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { ButtonLink } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";
import type { OrdersPage, OrderStatus, Overview } from "@/lib/orders";
import { OrdersTable } from "../OrdersTable";
import s from "../orders.module.css";

const FILTERS: Array<{ value: "all" | OrderStatus; label: string }> = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
];

/** All orders: status filter, search (from the global header) and paging. */
export function OrdersList() {
  const params = useSearchParams();
  const status = (FILTERS.find((f) => f.value === params.get("status"))?.value ?? "all") as "all" | OrderStatus;
  const q = params.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);

  const [data, setData] = useState<OrdersPage | null>(null);
  const [counts, setCounts] = useState<Overview["orders"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(null);
    const search = new URLSearchParams({ status, page: String(page), ...(q ? { q } : {}) });
    api<OrdersPage>(`/orders?${search}`, { signal: controller.signal })
      .then(setData)
      .catch((err) => {
        if ((err as Error).name !== "AbortError") setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
    return () => controller.abort();
  }, [status, q, page]);

  useEffect(() => {
    api<Overview>("/overview")
      .then((o) => setCounts(o.orders))
      .catch(() => undefined);
  }, []);

  const href = (next: Partial<{ status: string; page: number; q: string }>) => {
    const p = new URLSearchParams();
    const st = next.status ?? status;
    const query = next.q ?? q;
    const pg = next.page ?? 1;
    if (st !== "all") p.set("status", st);
    if (query) p.set("q", query);
    if (pg > 1) p.set("page", String(pg));
    const str = p.toString();
    return str ? `/orders?${str}` : "/orders";
  };

  const totalAll = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div>
      <div className={s.pageHeader}>
        <div>
          <h1 className={s.pageTitle}>Orders</h1>
          <p className={s.pageMeta}>Every order across your customers, newest activity first.</p>
        </div>
      </div>

      <div className={s.toolbar}>
        <nav aria-label="Filter orders by status">
          <ul className={s.tabs}>
            {FILTERS.map((f) => {
              const count = f.value === "all" ? totalAll : counts?.[f.value];
              const active = f.value === status;
              return (
                <li key={f.value}>
                  <Link href={href({ status: f.value })} className={`${s.tab} ${active ? s.tabActive : ""}`} aria-current={active ? "page" : undefined}>
                    {f.label}
                    {count != null && <span className={s.count}>{count}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {q && (
          <p className={s.searchNote} role="status">
            Results for “{q}”
            <Link href={href({ q: "" })} className={s.clear}>
              Clear search
            </Link>
          </p>
        )}
      </div>

      {error ? (
        <Alert title="We couldn’t load your orders">{error}</Alert>
      ) : !data ? (
        <div className={s.skeleton} aria-busy="true" aria-label="Loading orders" />
      ) : data.orders.length === 0 ? (
        <div className={`${s.card} ${s.empty}`}>
          {q || status !== "all" ? (
            <>
              <p className={s.emptyTitle}>No matching orders</p>
              <p className={s.emptyBody}>
                {q ? "Try a customer’s name, email or an order reference like PX-123456." : "Nothing in this status right now."}
              </p>
              <ButtonLink href="/orders" variant="secondary">
                Show all orders
              </ButtonLink>
            </>
          ) : (
            <>
              <p className={s.emptyTitle}>No orders yet</p>
              <p className={s.emptyBody}>Start with a customer — their order, measurements, designs and delivery all live in one place.</p>
              <ButtonLink href="/orders/new">Create order</ButtonLink>
            </>
          )}
        </div>
      ) : (
        <>
          <OrdersTable orders={data.orders} caption={`Orders${status !== "all" ? `, ${status}` : ""}${q ? `, matching ${q}` : ""}`} />
          <div className={s.pager}>
            <span>
              {(data.page - 1) * data.page_size + 1}–{(data.page - 1) * data.page_size + data.orders.length} of {data.total}
            </span>
            {pages > 1 && (
              <span className={s.pagerLinks}>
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
    </div>
  );
}
