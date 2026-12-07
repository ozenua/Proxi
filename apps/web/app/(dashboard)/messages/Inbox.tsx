"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { ORDER_STATUS_UI, orderTitle, timeAgo } from "@/lib/orders";
import { sectionHref, type InboxItem, type InboxTotals } from "@/lib/workspace";
import { LoadError, useLoad, usePolling } from "../ws";
import o from "../orders.module.css";
import s from "../workspace.module.css";

type Page = { conversations: InboxItem[]; totals: InboxTotals; page: number; page_size: number; total: number };

const FILTERS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "awaiting", label: "Comments to answer" },
] as const;

/**
 * Messages inbox: every order conversation in the workspace, latest first,
 * with unread messages and customer comments awaiting a reply. Each opens the
 * order's own conversation; comments open where they were left.
 */
export function Inbox() {
  const params = useSearchParams();
  const filter = (FILTERS.find((f) => f.value === params.get("filter"))?.value ?? "all") as (typeof FILTERS)[number]["value"];
  const path = `/conversations?filter=${filter}`;
  const { data, setData, error, reload } = useLoad<Page>(path);
  const poll = useCallback(async () => setData(await api<Page>(path)), [path, setData]);
  usePolling(poll, 15000, Boolean(data));

  return (
    <div>
      <div className={o.pageHeader}>
        <div>
          <h1 className={o.pageTitle}>Messages</h1>
          <p className={o.pageMeta}>Conversations with your customers, one per order. Updates automatically.</p>
        </div>
      </div>
      <div className={o.toolbar}>
        <nav aria-label="Filter conversations">
          <ul className={o.tabs}>
            {FILTERS.map((f) => {
              const count = !data ? null : f.value === "unread" ? data.totals.unread_conversations : f.value === "awaiting" ? data.totals.comments_awaiting_reply : null;
              return (
                <li key={f.value}>
                  <Link href={f.value === "all" ? "/messages" : `/messages?filter=${f.value}`} className={`${o.tab} ${filter === f.value ? o.tabActive : ""}`} aria-current={filter === f.value ? "page" : undefined}>
                    {f.label}
                    {count ? <span className={o.count}>{count}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {error ? (
        <LoadError title="We couldn’t load your messages" message={error.message} retry={reload} />
      ) : !data ? (
        <div className={o.skeleton} aria-busy="true" aria-label="Loading conversations" />
      ) : data.conversations.length === 0 ? (
        <div className={`${o.card} ${o.empty}`}>
          <p className={o.emptyTitle}>{filter === "all" ? "No conversations yet" : filter === "unread" ? "You’re all caught up" : "No comments waiting for you"}</p>
          <p className={o.emptyBody}>
            {filter === "all" ? "When you or a customer sends a message or comments on an order, it shows up here." : "New customer messages and comments will appear here."}
          </p>
          {filter !== "all" && (
            <ButtonLink href="/messages" variant="secondary">
              Show all conversations
            </ButtonLink>
          )}
        </div>
      ) : (
        <section className={s.card} aria-label="Conversations">
          <ul className={s.list}>
            {data.conversations.map((c) => {
              const unread = c.unread_count > 0;
              const status = ORDER_STATUS_UI[c.order.status];
              return (
                <li key={c.order.id} className={s.listItem} style={{ padding: 0 }}>
                  <Link href={sectionHref(c.order.id, c.unread_count || !c.comments_awaiting_reply ? "conversations" : "overview")} className={`${s.inboxItem} ${unread ? s.inboxUnread : ""}`} style={{ width: "100%" }}>
                    <span className={s.listBody}>
                      <span className={s.row} style={{ gap: 8 }}>
                        {unread && <span className={s.unreadDot} aria-hidden="true" />}
                        <span className={s.listTitle}>{c.customer.name}</span>
                        <span className={s.small}>
                          {orderTitle(c.order)} · {c.order.reference}
                        </span>
                      </span>
                      <span className={`${s.small} ${s.truncate}`}>
                        {c.last_message ? `${c.last_message.sender === "designer" ? "You: " : ""}${c.last_message.body || (c.last_message.has_attachments ? "Sent an attachment" : "")}` : "No messages yet — comments only"}
                      </span>
                    </span>
                    <span className={s.stackTight} style={{ alignItems: "flex-end" }}>
                      <time className={s.small} dateTime={c.last_activity_at}>
                        {timeAgo(c.last_activity_at)}
                      </time>
                      <span className={s.row} style={{ gap: 6 }}>
                        {unread && <Badge tone="error">{`${c.unread_count} new`}</Badge>}
                        {c.comments_awaiting_reply > 0 && <Badge tone="warning">{`${c.comments_awaiting_reply} comment${c.comments_awaiting_reply === 1 ? "" : "s"}`}</Badge>}
                        {!unread && !c.comments_awaiting_reply && <Badge tone={status.tone}>{status.label}</Badge>}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {data.total > data.page_size && <p className={s.small}>Showing the {data.page_size} most recent of {data.total} conversations.</p>}
        </section>
      )}
    </div>
  );
}
