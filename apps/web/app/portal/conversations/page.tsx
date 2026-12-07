"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/TextArea";
import { api, ApiError, NETWORK_ERROR } from "@/lib/api";
import { clientKey, dateTime, type Attachment, type Message, type MessageRef, type ReadState } from "@/lib/portal";
import { usePortal } from "../PortalProvider";
import { PortalHeader } from "../PortalShell";
import { AttachmentList, FilePicker, LoadError, Loading, useLoad, usePolling } from "../parts";
import s from "../portal.module.css";

type Page = { messages: Message[]; has_more: boolean; read_state: ReadState };
type Outgoing = { key: string; body: string; attachments: Attachment[]; replyTo: MessageRef | null; state: "sending" | "failed"; error?: string };

const POLL_MS = 5000;

/**
 * Conversations (FE-07): one thread with the designer. New messages arrive by
 * polling while the page is visible. Each send keeps its own idempotency key,
 * so "tap to retry" can never post twice, and failed text is never lost.
 */
export default function Conversations() {
  const { overview, refresh, handleError, preview } = usePortal();
  const { data, setData, error, reload } = useLoad<Page>("/customer-portal/messages");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [replyTo, setReplyTo] = useState<MessageRef | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [olderBusy, setOlderBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepOffset = useRef<number | null>(null);
  const designer = overview.business.name;

  // Opening the thread marks it read; update the badge.
  useEffect(() => {
    if (data) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data === null]);

  const onScroll = () => {
    const el = list.current;
    if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (keepOffset.current !== null) {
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
      const fresh = await api<Page>(`/customer-portal/messages${last ? `?after=${encodeURIComponent(last)}` : ""}`);
      setOffline(false);
      const incoming = fresh.messages.filter((m) => !data.messages.some((x) => x.id === m.id));
      setData((d) => (d ? { ...d, messages: [...d.messages, ...incoming.filter((m) => !d.messages.some((x) => x.id === m.id))], read_state: fresh.read_state } : d));
      if (!preview && incoming.some((m) => m.sender === "designer")) {
        await api("/customer-portal/messages/read", { body: {} });
        void refresh();
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === NETWORK_ERROR) setOffline(true);
      else handleError(err); // a revoked or expired link ends the session
    }
  }, [data, preview, refresh, handleError, setData]);
  usePolling(poll, POLL_MS, Boolean(data));

  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const seenUntil = data.read_state.other_read_at ? new Date(data.read_state.other_read_at).getTime() : 0;
  const lastMine = [...data.messages].reverse().find((m) => m.sender === "customer");

  async function send(msg: Outgoing) {
    atBottom.current = true;
    setOutgoing((o) => [...o.filter((x) => x.key !== msg.key), { ...msg, state: "sending", error: undefined }]);
    try {
      const { message } = await api<{ message: Message }>("/customer-portal/messages", {
        body: { body: msg.body, client_key: msg.key, attachment_ids: msg.attachments.map((a) => a.id), reply_to_id: msg.replyTo?.id ?? null },
      });
      setOffline(false);
      setOutgoing((o) => o.filter((x) => x.key !== msg.key));
      setData((d) => (d ? { ...d, messages: d.messages.some((m) => m.id === message.id) ? d.messages : [...d.messages, message] } : d));
    } catch (err) {
      const offlineNow = err instanceof ApiError && err.code === NETWORK_ERROR;
      if (offlineNow) setOffline(true);
      setOutgoing((o) => o.map((x) => (x.key === msg.key ? { ...x, state: "failed", error: offlineNow ? "You’re offline." : handleError(err) } : x)));
    }
  }

  function submit() {
    if (!body.trim() && files.length === 0) return;
    const msg: Outgoing = { key: clientKey(), body: body.trim(), attachments: files, replyTo, state: "sending" };
    setBody("");
    setFiles([]);
    setReplyTo(null);
    void send(msg);
  }

  async function loadOlder() {
    if (!data?.messages.length) return;
    setOlderBusy(true);
    try {
      const page = await api<Page>(`/customer-portal/messages?before=${encodeURIComponent(data.messages[0].created_at)}`);
      if (list.current) keepOffset.current = list.current.scrollHeight - list.current.scrollTop;
      setData({ ...data, messages: [...page.messages, ...data.messages], has_more: page.has_more });
    } catch (err) {
      if (err instanceof ApiError && err.code === NETWORK_ERROR) setOffline(true);
      else handleError(err);
    } finally {
      setOlderBusy(false);
    }
  }

  const quote = (q: MessageRef) => (
    <span className={s.quote}>
      <strong>{q.sender === "customer" ? "You" : designer}</strong> {q.body.slice(0, 120)}
      {q.body.length > 120 ? "…" : ""}
    </span>
  );

  return (
    <>
      <PortalHeader title="Conversations" lead={`Messages with ${designer} about this order. New messages appear automatically.`} />
      <section className={s.card} aria-label="Messages" style={{ maxWidth: 820 }}>
        {offline && (
          <p className={s.fieldError} role="status">
            You’re offline. We’ll keep trying; nothing you’ve written is lost.
          </p>
        )}
        <div ref={list} className={s.threadScroll} onScroll={onScroll}>
          {data.has_more && (
            <div style={{ marginBottom: 12 }}>
              <Button variant="ghost" size="sm" onClick={() => void loadOlder()} loading={olderBusy}>
                Show earlier messages
              </Button>
            </div>
          )}
          {data.messages.length === 0 && outgoing.length === 0 ? (
            <p className={s.muted}>No messages yet. Ask a question or share a reference image — {designer} gets an email.</p>
          ) : (
            <ol className={s.thread} style={{ listStyle: "none", margin: 0, padding: 0 }} aria-live="polite">
              {data.messages.map((m) => {
                const mine = m.sender === "customer";
                return (
                  <li key={m.id} className={`${s.bubbleRow} ${mine ? s.mine : ""}`}>
                    {m.reply_to && quote(m.reply_to)}
                    {m.body && <p className={s.bubble}>{m.body}</p>}
                    <AttachmentList items={m.attachments} />
                    <span className={s.spread} style={{ gap: 8 }}>
                      <span className={s.small}>
                        {mine ? "You" : (m.sender_name ?? designer)} · {dateTime(m.created_at)}
                        {mine && m.id === lastMine?.id && (new Date(m.created_at).getTime() <= seenUntil ? " · Seen" : " · Sent")}
                      </span>
                      {!preview && (
                        <button type="button" className={s.textButton} onClick={() => setReplyTo({ id: m.id, sender: m.sender, sender_name: m.sender_name, body: m.body })} aria-label={`Reply to ${mine ? "your" : `${designer}’s`} message`}>
                          Reply
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
              {outgoing.map((m) => (
                <li key={m.key} className={`${s.bubbleRow} ${s.mine} ${m.state === "failed" ? s.failedBubble : ""}`}>
                  {m.replyTo && quote(m.replyTo)}
                  {m.body && <p className={s.bubble}>{m.body}</p>}
                  <AttachmentList items={m.attachments} />
                  {m.state === "sending" ? (
                    <span className={s.small}>Sending…</span>
                  ) : (
                    <span className={s.spread} style={{ gap: 8 }}>
                      <span className={s.fieldError}>Not sent. {m.error}</span>
                      <button type="button" className={s.retry} onClick={() => void send(m)}>
                        Tap to retry
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
        {!preview && (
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
                  Replying to {replyTo.sender === "customer" ? "yourself" : designer}: “{replyTo.body.slice(0, 80)}
                  {replyTo.body.length > 80 ? "…" : ""}”
                </span>
                <button type="button" className={s.textButton} onClick={() => setReplyTo(null)}>
                  Cancel
                </button>
              </div>
            )}
            <TextArea
              label="Write a message"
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
            <div className={s.spread}>
              <FilePicker value={files} onChange={setFiles} label="Attach" />
              <Button type="submit" disabled={!body.trim() && files.length === 0}>
                Send
              </Button>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
