"use client";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { clientKey, dateTime, type Attachment, type Message } from "@/lib/portal";
import { usePortal } from "../PortalProvider";
import { PortalHeader } from "../PortalShell";
import { AttachmentList, FilePicker, LoadError, Loading, useAction, useLoad } from "../parts";
import s from "../portal.module.css";

type Page = { messages: Message[]; has_more: boolean };

/** Conversations (FE-07): one thread with the designer, idempotent sends. */
export default function Conversations() {
  const { overview, refresh } = usePortal();
  const { data, setData, error, reload } = useLoad<Page>("/customer-portal/messages");
  const action = useAction();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  // One key per draft: a retried send after a network blip can't post twice.
  const key = useRef(clientKey());
  const end = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState(false);

  // Opening the thread marks it read; update the badge.
  useEffect(() => {
    if (data) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data === null]);

  useEffect(() => {
    if (!older) end.current?.scrollIntoView({ block: "end" });
  }, [data?.messages.length, older]);

  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;

  async function loadOlder() {
    if (!data?.messages.length) return;
    setOlder(true);
    const page = await action.run(() => api<Page>(`/customer-portal/messages?before=${encodeURIComponent(data.messages[0].created_at)}`));
    if (page) setData({ messages: [...page.messages, ...data.messages], has_more: page.has_more });
  }

  async function send() {
    setOlder(false);
    const out = await action.run(() => api<{ message: Message }>("/customer-portal/messages", { body: { body, client_key: key.current, attachment_ids: files.map((f) => f.id) } }));
    if (out && data) {
      setData({ ...data, messages: [...data.messages.filter((m) => m.id !== out.message.id), out.message] });
      setBody("");
      setFiles([]);
      key.current = clientKey();
    }
  }

  return (
    <>
      <PortalHeader title="Conversations" lead={`Messages with ${overview.business.name} about this order.`} />
      <section className={s.card} aria-label="Messages" style={{ maxWidth: 820 }}>
        {data.has_more && (
          <div>
            <Button variant="ghost" size="sm" onClick={() => void loadOlder()} loading={action.busy && older}>
              Show earlier messages
            </Button>
          </div>
        )}
        {data.messages.length === 0 ? (
          <p className={s.muted}>No messages yet. Ask a question or share a reference image — your designer gets an email.</p>
        ) : (
          <ol className={s.thread} style={{ listStyle: "none", margin: 0, padding: 0 }} aria-live="polite">
            {data.messages.map((m) => (
              <li key={m.id} className={`${s.bubbleRow} ${m.sender === "customer" ? s.mine : ""}`}>
                {m.body && <p className={s.bubble}>{m.body}</p>}
                <AttachmentList items={m.attachments} />
                <span className={s.small}>
                  {m.sender === "customer" ? "You" : (m.sender_name ?? overview.business.name)} · {dateTime(m.created_at)}
                </span>
              </li>
            ))}
          </ol>
        )}
        <div ref={end} />
        <form
          className={s.composer}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {action.error && <Alert title="Message not sent">{action.error} Your text is still here — try again.</Alert>}
          <TextArea
            label="Write a message"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={4000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className={s.spread}>
            <FilePicker value={files} onChange={setFiles} label="Attach" />
            <Button type="submit" loading={action.busy && !older} loadingLabel="Sending…" disabled={!body.trim() && files.length === 0}>
              Send
            </Button>
          </div>
        </form>
      </section>
    </>
  );
}
