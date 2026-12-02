"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Modal } from "@/components/ui/Modal";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { ADJUSTMENT_STATUS, dateTime, type Adjustment } from "@/lib/portal";
import { PortalHeader } from "../../PortalShell";
import { AttachmentList, LoadError, Loading, useAction, useLoad } from "../../parts";
import s from "../../portal.module.css";

const CLOSED = ["completed", "declined", "withdrawn"];

/** Adjustment detail (FE-08): history, replies and withdrawal. */
export default function AdjustmentPage() {
  const { adjustmentId } = useParams<{ adjustmentId: string }>();
  const { data, setData, error, reload } = useLoad<{ adjustment: Adjustment }>(`/customer-portal/adjustments/${adjustmentId}`);
  const action = useAction();
  const [reply, setReply] = useState("");
  const [confirm, setConfirm] = useState(false);

  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const a = data.adjustment;
  const st = ADJUSTMENT_STATUS[a.status] ?? ADJUSTMENT_STATUS.submitted;
  const closed = CLOSED.includes(a.status);

  async function post(path: string, body?: unknown) {
    const out = await action.run(() => api<{ adjustment: Adjustment }>(`/customer-portal/adjustments/${a.id}/${path}`, { method: "POST", body: body ?? {} }));
    if (out) {
      setData(out);
      setReply("");
      setConfirm(false);
    }
  }

  return (
    <>
      <Link href="/portal/adjustments" className={s.back}>
        ← Adjustments
      </Link>
      <PortalHeader title={a.title} lead={`${a.garment ? `${a.garment.name} · ` : ""}Sent ${dateTime(a.created_at)}`} action={<Badge tone={st.tone}>{st.label}</Badge>} />
      <div className={s.grid}>
        <div className={s.col}>
          {a.status === "awaiting_clarification" && (
            <Notice tone="warning" title="Your designer has a question">
              Reply below so they can carry on.
            </Notice>
          )}
          <section className={s.card}>
            <p className={s.muted} style={{ color: "var(--color-ink)", whiteSpace: "pre-wrap" }}>
              {a.description}
            </p>
            <AttachmentList items={a.attachments} />
            {a.fitting && <p className={s.small}>Related fitting: {a.fitting.title}, {dateTime(a.fitting.starts_at)}</p>}
          </section>
          <section className={s.card} aria-labelledby="history">
            <h2 id="history" className={s.cardTitle}>
              History
            </h2>
            <ol className={s.thread} style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {a.notes.map((n) => (
                <li key={n.id} className={`${s.bubbleRow} ${n.author === "customer" ? s.mine : ""}`}>
                  {n.body && <p className={s.bubble}>{n.body}</p>}
                  <span className={s.small}>
                    {n.author === "customer" ? "You" : "Your designer"}
                    {n.status ? ` · ${(ADJUSTMENT_STATUS[n.status] ?? { label: n.status }).label}` : ""} · {dateTime(n.created_at)}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className={s.col}>
          {action.error && <Alert title="That didn’t go through">{action.error}</Alert>}
          {!closed && (
            <form
              className={s.card}
              onSubmit={(e) => {
                e.preventDefault();
                void post("messages", { body: reply });
              }}
            >
              <h2 className={s.cardTitle}>Reply</h2>
              <TextArea label="Add details or answer a question" value={reply} onChange={(e) => setReply(e.target.value)} rows={4} maxLength={4000} />
              <div>
                <Button type="submit" loading={action.busy && !confirm} loadingLabel="Sending…" disabled={!reply.trim()}>
                  Send reply
                </Button>
              </div>
            </form>
          )}
          {a.can_withdraw && (
            <section className={s.card}>
              <p className={s.muted}>Changed your mind? You can withdraw this until your designer starts work.</p>
              <div>
                <Button variant="secondary" onClick={() => setConfirm(true)}>
                  Withdraw request
                </Button>
              </div>
            </section>
          )}
          {closed && <p className={s.small}>This request is closed. Start a new one if you need another change.</p>}
        </div>
      </div>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        tone="danger"
        title="Withdraw this request?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Keep it
            </Button>
            <Button variant="destructive" loading={action.busy} loadingLabel="Withdrawing…" onClick={() => void post("withdraw")}>
              Withdraw
            </Button>
          </>
        }
      >
        Your designer won’t work on “{a.title}”. You can send a new request later.
      </Modal>
    </>
  );
}
