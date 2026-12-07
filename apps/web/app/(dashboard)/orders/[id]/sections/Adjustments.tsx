"use client";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { ADJUSTMENT_ACTION, ADJUSTMENT_STATUS, dateTime, sectionHref, type AdjustmentDetail, type AdjustmentRow, type AdjustmentStatus, type Fitting } from "@/lib/workspace";
import { AttachmentList, Card, Empty, FieldError, LoadError, Skeleton, useAction, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

/** Adjustments (PRD §9, WS-ORD-08): review customer alteration requests through valid status changes. */
export function Adjustments() {
  const { order, item, go } = useOrder();
  const list = useLoad<{ adjustments: AdjustmentRow[] }>(item ? null : `/orders/${order.id}/adjustments`);

  if (item) return <AdjustmentDetailView id={item} />;
  if (list.error) return <LoadError message={list.error.message} retry={list.reload} />;
  if (!list.data) return <Skeleton rows={3} label="Loading adjustments" />;
  const rows = list.data.adjustments;
  const pending = rows.filter((a) => a.needs_response);
  const rest = rows.filter((a) => !a.needs_response);

  return (
    <Card title={`Adjustment requests (${rows.length})`} id="adjustments">
      <p className={s.small}>Customers send alteration requests from their order portal. Their original request is never edited.</p>
      {rows.length === 0 ? (
        <Empty title="No adjustment requests">When the customer asks for an alteration, it shows up here.</Empty>
      ) : (
        <ul className={s.list}>
          {[...pending, ...rest].map((a) => (
            <li key={a.id} className={s.listItem}>
              <button type="button" className={`${s.rowLink} ${a.needs_response ? s.pending : ""}`} onClick={() => go("production", a.id, "alterations")}>
                <span className={s.listBody}>
                  <span className={s.listTitle}>{a.title}</span>
                  <span className={s.small}>
                    {[a.garment?.name, a.fitting?.title, `Sent ${dateTime(a.created_at)}`, a.attachment_count ? `${a.attachment_count} photo${a.attachment_count === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}
                  </span>
                  {a.needs_response && <span className={s.small} style={{ color: "var(--color-warning)", fontWeight: 600 }}>Needs your response</span>}
                </span>
                <Badge tone={ADJUSTMENT_STATUS[a.status].tone}>{ADJUSTMENT_STATUS[a.status].label}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AdjustmentDetailView({ id }: { id: string }) {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<{ adjustment: AdjustmentDetail }>(`/orders/${order.id}/adjustments/${id}`);
  const fittings = useLoad<{ fittings: Fitting[] }>(`/orders/${order.id}/fittings`);
  const action = useAction(() => void refresh());
  const [message, setMessage] = useState("");
  const [next, setNext] = useState<AdjustmentStatus | null>(null);

  if (error) {
    return (
      <div className={s.stack}>
        <Link href={sectionHref(order.id, "production", null, "alterations")} className={s.back}>
          ← All adjustments
        </Link>
        <LoadError message={error.status === 404 ? "This request isn’t part of this order." : error.message} retry={error.status === 404 ? undefined : reload} />
      </div>
    );
  }
  if (!data) return <Skeleton rows={4} label="Loading adjustment" />;
  const a = data.adjustment;
  const closed = a.allowed_statuses.length === 0;
  const askNeedsText = next === "awaiting_clarification" && !message.trim();

  async function submit(body: Record<string, unknown>) {
    const out = await action.run(() => api<{ adjustment: AdjustmentDetail }>(`/orders/${order.id}/adjustments/${a.id}`, { method: "PATCH", body }));
    if (out) {
      setData(out);
      setMessage("");
      setNext(null);
    }
  }

  return (
    <div className={s.stack}>
      <Link href={sectionHref(order.id, "production", null, "alterations")} className={s.back}>
        ← All adjustments
      </Link>
      <div className={s.grid}>
        <div className={s.stack}>
          <Card title={a.title} id="adjustment" action={<Badge tone={ADJUSTMENT_STATUS[a.status].tone}>{ADJUSTMENT_STATUS[a.status].label}</Badge>}>
            <p className={s.eyebrow}>Customer’s request · {dateTime(a.created_at)}</p>
            <p className={s.body}>{a.description}</p>
            <AttachmentList items={a.attachments} />
            <dl className={s.dl}>
              <dt>Garment</dt>
              <dd>{a.garment ? <Link href={sectionHref(order.id, "garments", a.garment.id)} className={s.link}>{a.garment.name}</Link> : "Not specified"}</dd>
              <dt>Fitting</dt>
              <dd>{a.fitting ? `${a.fitting.title} · ${dateTime(a.fitting.starts_at)}` : "Not linked"}</dd>
            </dl>
          </Card>
          <Card title="History" id="history">
            <ol className={s.thread}>
              {a.notes.map((n) => (
                <li key={n.id} className={`${s.bubbleRow} ${n.author === "designer" ? s.mine : ""}`}>
                  {n.body && <p className={s.bubble}>{n.body}</p>}
                  <span className={s.small}>
                    {n.author === "designer" ? "You" : order.customer.name}
                    {n.status ? ` · ${ADJUSTMENT_STATUS[n.status]?.label ?? n.status}` : ""} · {dateTime(n.created_at)}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className={s.stack}>
          {!readOnly && !closed && (
            <Card title="Respond" id="respond">
              {action.error && <Alert title="That didn’t go through">{action.error}</Alert>}
              <div className={s.stackTight}>
                <p className={s.small}>Change the status (optional)</p>
                <div className={s.row}>
                  {a.allowed_statuses.map((st) => (
                    <Button key={st} size="sm" variant={next === st ? "primary" : "secondary"} aria-pressed={next === st} onClick={() => setNext(next === st ? null : st)}>
                      {ADJUSTMENT_ACTION[st]}
                    </Button>
                  ))}
                </div>
              </div>
              <TextArea
                label={next === "awaiting_clarification" ? "Your question for the customer" : next === "declined" ? "Explanation (optional)" : "Message to the customer (optional)"}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={4000}
                invalid={Boolean(action.fields.message)}
              />
              <FieldError message={action.fields.message} />
              <div>
                <Button loading={action.busy} loadingLabel="Saving…" disabled={(!next && !message.trim()) || askNeedsText} onClick={() => void submit({ status: next ?? undefined, message: message.trim() || null })}>
                  {next ? `${ADJUSTMENT_ACTION[next]}${message.trim() ? " and send" : ""}` : "Send reply"}
                </Button>
              </div>
              <p className={s.small}>The customer sees your reply and the new status, and gets an email.</p>
            </Card>
          )}
          {closed && <p className={s.muted}>This request is {ADJUSTMENT_STATUS[a.status].label.toLowerCase()}. Its history is kept.</p>}
          {!readOnly && (
            <Card title="Linked fitting" id="link-fitting">
              <Select
                label="Fitting"
                value={a.fitting?.id ?? ""}
                options={[{ value: "", label: "No fitting" }, ...(fittings.data?.fittings ?? []).map((f) => ({ value: f.id, label: `${f.title} · ${dateTime(f.starts_at)}` }))]}
                onChange={(v) => void submit({ fitting_id: v || null })}
              />
              {!fittings.data?.fittings.length && <p className={s.small}>Schedule a fitting in Fittings to link it here.</p>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
