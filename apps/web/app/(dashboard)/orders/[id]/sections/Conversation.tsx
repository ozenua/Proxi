"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/TextArea";
import { api, ApiError, NETWORK_ERROR } from "@/lib/api";
import { dateTime, newKey, type Attachment, type Message, type MessageRef, type ReadState } from "@/lib/workspace";
import { AttachmentList, Card, Empty, FilePicker, LoadError, Skeleton, useErrorText, useLoad, usePolling } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

type Thread = { messages: Message[]; has_more: boolean; read_state: ReadState; customer: { name: string; invited: boolean } };
type Outgoing = { key: string; body: string; attachments: Attachment[]; replyTo: MessageRef | null; state: "sending" | "failed"; error?: string };

const POLL_MS = 5000;

/**
 * Order conversation (PRD §8, WS-ORD-07). New messages arrive by polling
 * while the tab is visible; each send carries an idempotency key so retrying
 * a failed message can never post it twice, and the text stays on screen
 * until the server confirms it.
 */
export function Conversation() {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<Thread>(`/orders/${order.id}/conversation`);
  const text = useErrorText();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [replyTo, setReplyTo] = useState<MessageRef | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [olderBusy, setOlderBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepOffset = useRef<number | null>(null);

  // Opening the thread marks customer messages read; update the tab badge.
  useEffect(() => {
    if (data) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(data)]);

  // Follow new messages only when the reader is already at the bottom.
  const onScroll = () => {
    const el = list.current;
    if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (keepOffset.current !== null) {
      // Older messages were added on top: keep the same message in view.
      el.scrollTop = el.scrollHeight - keepOffset.current;
      keepOffset.current = null;
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [data?.messages.length, outgoing.length]);

  const poll = useCallback(async () => {
    if (!data) return;
    const last = data.messages[data.messages.length - 1]?.created_at;
    try {
      const fresh = await api<Thread>(`/orders/${order.id}/conversation${last ? `?after=${encodeURIComponent(last)}` : ""}`);
      setOffline(false);
      const incoming = fresh.messages.filter((m) => !data.messages.some((x) => x.id === m.id));
      setData((d) => (d ? { ...d, messages: [...d.messages, ...incoming.filter((m) => !d.messages.some((x) => x.id === m.id))], read_state: fresh.read_state } : d));
      if (incoming.some((m) => m.sender === "customer")) {
        await api(`/orders/${order.id}/messages/read`, { body: {} });
        void refresh();
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === NETWORK_ERROR) setOffline(true);
    }
  }, [data, order.id, refresh, setData]);
  usePolling(poll, POLL_MS, Boolean(data));

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={4} label="Loading conversation" />;
  const seenUntil = data.read_state.other_read_at ? new Date(data.read_state.other_read_at).getTime() : 0;
  const lastMine = [...data.messages].reverse().find((m) => m.sender === "designer");

  async function send(msg: Outgoing) {
    atBottom.current = true;
    setOutgoing((o) => [...o.filter((x) => x.key !== msg.key), { ...msg, state: "sending", error: undefined }]);
    try {
      const { message } = await api<{ message: Message }>(`/orders/${order.id}/messages`, {
        body: { body: msg.body, client_key: msg.key, attachment_ids: msg.attachments.map((a) => a.id), reply_to_id: msg.replyTo?.id ?? null },
      });
      setOffline(false);
      setOutgoing((o) => o.filter((x) => x.key !== msg.key));
      setData((d) => (d ? { ...d, messages: d.messages.some((m) => m.id === message.id) ? d.messages : [...d.messages, message] } : d));
    } catch (err) {
      if (err instanceof ApiError && err.code === NETWORK_ERROR) setOffline(true);
      setOutgoing((o) => o.map((x) => (x.key === msg.key ? { ...x, state: "failed", error: text(err) } : x)));
    }
  }

  function submit() {
    if (!body.trim()) return;
    const msg: Outgoing = { key: newKey(), body: body.trim(), attachments: files, replyTo, state: "sending" };
    setBody("");
    setFiles([]);
    setReplyTo(null);
    void send(msg);
  }

  async function older() {
    if (!data?.messages.length) return;
    setOlderBusy(true);
    try {
      const page = await api<Thread>(`/orders/${order.id}/conversation?before=${encodeURIComponent(data.messages[0]!.created_at)}`);
      if (list.current) keepOffset.current = list.current.scrollHeight - list.current.scrollTop;
      setData({ ...data, messages: [...page.messages, ...data.messages], has_more: page.has_more });
    } catch (err) {
      if (err instanceof ApiError && err.code === NETWORK_ERROR) setOffline(true);
    } finally {
      setOlderBusy(false);
    }
  }

  return (
    <Card title={`Conversation with ${data.customer.name}`} id="conversation">
      {offline && (
        <p className={s.fieldError} role="status">
          You’re offline. New messages will appear when the connection is back.
        </p>
      )}
      {!data.customer.invited && <p className={s.small}>The customer hasn’t got an active link yet, so they won’t see messages until you invite them.</p>}
      <div ref={list} className={s.threadScroll} onScroll={onScroll}>
        {data.has_more && (
          <div style={{ marginBottom: 12 }}>
            <Button size="sm" variant="secondary" loading={olderBusy} loadingLabel="Loading…" onClick={() => void older()}>
              Show earlier messages
            </Button>
          </div>
        )}
        {data.messages.length === 0 && outgoing.length === 0 ? (
          <Empty title="No messages yet">Messages here are shared with the customer in their order portal. Design, garment and fitting feedback stays with those items as comments.</Empty>
        ) : (
          <ol className={s.thread} aria-live="polite" aria-label="Messages">
            {data.messages.map((m) => {
              const mine = m.sender === "designer";
              return (
                <li key={m.id} className={`${s.bubbleRow} ${mine ? s.mine : ""}`}>
                  {m.reply_to && <Quote q={m.reply_to} customer={data.customer.name} />}
                  {m.body && <p className={s.bubble}>{m.body}</p>}
                  <AttachmentList items={m.attachments} />
                  <span className={s.row} style={{ gap: 8 }}>
                    <span className={s.small}>
                      {mine ? "You" : data.customer.name} · {dateTime(m.created_at)}
                      {mine && m.id === lastMine?.id && (new Date(m.created_at).getTime() <= seenUntil ? " · Seen" : " · Sent")}
                    </span>
                    {!readOnly && (
                      <button type="button" className={s.textButton} onClick={() => setReplyTo({ id: m.id, sender: m.sender, sender_name: m.sender_name, body: m.body })} aria-label={`Reply to message from ${mine ? "you" : data.customer.name}`}>
                        Reply
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
            {outgoing.map((m) => (
              <li key={m.key} className={`${s.bubbleRow} ${s.mine} ${m.state === "failed" ? s.failed : ""}`}>
                {m.replyTo && <Quote q={m.replyTo} customer={data.customer.name} />}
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
      </div>
      {!readOnly && (
        <form
          className={s.composer}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {replyTo && (
            <div className={s.replyingTo}>
              <span className={s.small}>
                Replying to {replyTo.sender === "designer" ? "yourself" : data.customer.name}: “{replyTo.body.slice(0, 80)}
                {replyTo.body.length > 80 ? "…" : ""}”
              </span>
              <button type="button" className={s.textButton} onClick={() => setReplyTo(null)}>
                Cancel
              </button>
            </div>
          )}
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
              if (e.key === "Escape" && replyTo) setReplyTo(null);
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

function Quote({ q, customer }: { q: MessageRef; customer: string }) {
  return (
    <span className={s.quote}>
      <strong>{q.sender === "designer" ? "You" : customer}</strong> {q.body.slice(0, 120)}
      {q.body.length > 120 ? "…" : ""}
    </span>
  );
}
