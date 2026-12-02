"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { dateTime, newKey, type Attachment, type Message } from "@/lib/workspace";
import { AttachmentList, Card, Empty, FilePicker, LoadError, Skeleton, useErrorText, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

type Thread = { messages: Message[]; has_more: boolean; customer: { name: string; invited: boolean } };
type Outgoing = { key: string; body: string; attachments: Attachment[]; state: "sending" | "failed"; error?: string };

/**
 * Order conversation (PRD §8, WS-ORD-07). Each send carries an idempotency
 * key, so retrying a failed message can never post it twice, and the text
 * stays on screen until the server confirms it.
 */
export function Conversation() {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<Thread>(`/orders/${order.id}/conversation`);
  const text = useErrorText();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [olderBusy, setOlderBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  // Opening the thread marks customer messages read; update the tab badge.
  useEffect(() => {
    if (data) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(data)]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [data?.messages.length, outgoing.length]);

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={4} label="Loading conversation" />;

  async function send(msg: Outgoing) {
    setOutgoing((o) => [...o.filter((x) => x.key !== msg.key), { ...msg, state: "sending", error: undefined }]);
    try {
      const { message } = await api<{ message: Message }>(`/orders/${order.id}/messages`, { body: { body: msg.body, client_key: msg.key, attachment_ids: msg.attachments.map((a) => a.id) } });
      setOutgoing((o) => o.filter((x) => x.key !== msg.key));
      setData((d) => (d ? { ...d, messages: d.messages.some((m) => m.id === message.id) ? d.messages : [...d.messages, message] } : d));
    } catch (err) {
      setOutgoing((o) => o.map((x) => (x.key === msg.key ? { ...x, state: "failed", error: text(err) } : x)));
    }
  }

  function submit() {
    if (!body.trim()) return;
    const msg: Outgoing = { key: newKey(), body: body.trim(), attachments: files, state: "sending" };
    setBody("");
    setFiles([]);
    void send(msg);
  }

  async function older() {
    if (!data?.messages.length) return;
    setOlderBusy(true);
    try {
      const page = await api<Thread>(`/orders/${order.id}/conversation?before=${encodeURIComponent(data.messages[0]!.created_at)}`);
      setData({ ...data, messages: [...page.messages, ...data.messages], has_more: page.has_more });
    } catch {
      /* keep what we have */
    } finally {
      setOlderBusy(false);
    }
  }

  return (
    <Card title={`Conversation with ${data.customer.name}`} id="conversation">
      {!data.customer.invited && <p className={s.small}>The customer hasn’t got an active link yet, so they won’t see messages until you invite them.</p>}
      {data.has_more && (
        <div>
          <Button size="sm" variant="secondary" loading={olderBusy} loadingLabel="Loading…" onClick={() => void older()}>
            Show earlier messages
          </Button>
        </div>
      )}
      {data.messages.length === 0 && outgoing.length === 0 ? (
        <Empty title="No messages yet">Messages here are shared with the customer in their order portal. Everything stays attached to this order.</Empty>
      ) : (
        <ol className={s.thread} aria-live="polite">
          {data.messages.map((m) => (
            <li key={m.id} className={`${s.bubbleRow} ${m.sender === "designer" ? s.mine : ""}`}>
              <p className={s.bubble}>{m.body}</p>
              <AttachmentList items={m.attachments} />
              <span className={s.small}>
                {m.sender === "designer" ? "You" : data.customer.name} · {dateTime(m.created_at)}
              </span>
            </li>
          ))}
          {outgoing.map((m) => (
            <li key={m.key} className={`${s.bubbleRow} ${s.mine} ${m.state === "failed" ? s.failed : ""}`}>
              <p className={s.bubble}>{m.body}</p>
              {m.state === "sending" ? (
                <span className={s.small}>Sending…</span>
              ) : (
                <span className={s.row}>
                  <span className={s.fieldError}>Not sent. {m.error}</span>
                  <Button size="sm" variant="secondary" onClick={() => void send(m)}>
                    Retry
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setOutgoing((o) => o.filter((x) => x.key !== m.key))}>
                    Discard
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      <div ref={bottom} />
      {!readOnly && (
        <form
          className={s.composer}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <TextArea
            label={`Message ${data.customer.name.split(" ")[0]}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={4000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className={s.rowBetween}>
            <FilePicker orderId={order.id} value={files} onChange={setFiles} />
            <Button type="submit" disabled={!body.trim()}>
              Send
            </Button>
          </div>
          <p className={s.small}>The customer gets an email when you send a message. ⌘/Ctrl + Enter to send.</p>
        </form>
      )}
    </Card>
  );
}
