"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/orders";
import { dateTime, sectionHref, type ActivityItem } from "@/lib/workspace";
import { Card, Empty, LoadError, PrivateTag, Skeleton, useErrorText, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

/** Order activity (PRD §13, WS-ORD-12): append-only history, internal vs customer-visible labelled. */
export function Activity() {
  const { order } = useOrder();
  const { data, setData, error, reload } = useLoad<{ events: ActivityItem[]; has_more: boolean }>(`/orders/${order.id}/activity`);
  const text = useErrorText();
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={6} label="Loading activity" />;

  async function more() {
    if (!data?.events.length) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const older = await api<{ events: ActivityItem[]; has_more: boolean }>(`/orders/${order.id}/activity?before=${encodeURIComponent(data.events.at(-1)!.created_at)}`);
      setData({ events: [...data.events, ...older.events], has_more: older.has_more });
    } catch (err) {
      setMoreError(text(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <Card title="Activity" id="activity">
      <p className={s.small}>Everything that happened on this order. Events marked Internal are never shown to the customer.</p>
      {data.events.length ? <ActivityList events={data.events} orderId={order.id} /> : <Empty title="No activity yet" />}
      {moreError && <p className={s.fieldError}>{moreError}</p>}
      {data.has_more && (
        <div>
          <Button variant="secondary" size="sm" loading={loadingMore} loadingLabel="Loading…" onClick={() => void more()}>
            Show older activity
          </Button>
        </div>
      )}
    </Card>
  );
}

export function ActivityList({ events, orderId }: { events: ActivityItem[]; orderId: string }) {
  return (
    <ol className={s.list}>
      {events.map((e) => {
        const href = e.section !== "overview" ? sectionHref(orderId, e.section, e.item) : null;
        return (
          <li key={e.id} className={s.event}>
            <span className={s.eventText}>
              <strong>{e.actor.name}</strong> {e.text}
              {href && (
                <>
                  {" · "}
                  <Link href={href} className={s.link}>
                    View
                  </Link>
                </>
              )}
            </span>
            <time className={s.small} dateTime={e.created_at} title={dateTime(e.created_at)}>
              {timeAgo(e.created_at)}
            </time>
            <span className={s.eventMeta}>
              {e.visibility === "internal" ? <PrivateTag>Internal</PrivateTag> : <span className={s.visTag}>Customer can see</span>}
              <span>{e.actor.type === "customer" ? "Customer" : e.actor.type === "user" ? "Studio" : "System"}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
