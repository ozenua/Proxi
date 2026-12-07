"use client";
import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Controls";
import { TextArea } from "@/components/ui/TextArea";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError, NETWORK_ERROR } from "@/lib/api";
import { dateTime, newKey, type Attachment, type CommentContextType, type CommentEntry, type CommentThread as Thread } from "@/lib/workspace";
import { AttachmentList, Empty, FilePicker, PrivateTag, Skeleton, useErrorText, useLoad, usePolling } from "./ws";
import s from "./workspace.module.css";

type Props = {
  orderId: string;
  contextType: CommentContextType;
  /** The garment/design/fitting id; omit for order-level comments. */
  contextId?: string;
  /** Design version the comments are about. */
  version?: number;
  readOnly?: boolean;
  /** Shown in the empty state, e.g. "this design version". */
  subject: string;
};

/**
 * Comments attached to one thing on the order (order, garment, design version
 * or fitting). Designers choose per comment whether the customer can see it;
 * replies follow their thread. Updates by polling while visible.
 */
export function CommentThread({ orderId, contextType, contextId, version, readOnly, subject }: Props) {
  const query = new URLSearchParams({ context_type: contextType, ...(contextId ? { context_id: contextId } : {}), ...(version ? { version: String(version) } : {}) });
  const path = `/orders/${orderId}/comments?${query}`;
  const { data, setData, error, reload } = useLoad<{ comments: Thread[] }>(path);
  const poll = useCallback(async () => setData(await api<{ comments: Thread[] }>(path)), [path, setData]);
  usePolling(poll, 15000, Boolean(data));

  if (error) {
    return (
      <p className={s.fieldError} role="alert">
        Comments couldn’t load. {error.message}{" "}
        <button type="button" className={s.textButton} onClick={() => void reload()}>
          Retry
        </button>
      </p>
    );
  }
  if (!data) return <Skeleton rows={1} label="Loading comments" />;

  const upsert = (t: Thread) => setData((d) => (d ? { comments: d.comments.some((x) => x.id === t.id) ? d.comments.map((x) => (x.id === t.id ? t : x)) : [...d.comments, t] } : d));

  return (
    <div className={s.stack}>
      {data.comments.length === 0 ? (
        <Empty title="No comments yet">{`Comments on ${subject} stay with it, separate from the general conversation.`}</Empty>
      ) : (
        <ol className={s.comments} aria-label="Comments">
          {data.comments.map((t) => (
            <ThreadItem key={t.id} thread={t} orderId={orderId} readOnly={readOnly} onSaved={upsert} />
          ))}
        </ol>
      )}
      {!readOnly && <Composer orderId={orderId} target={{ context_type: contextType, context_id: contextId, version }} onSaved={upsert} label={`Comment on ${subject}`} allowInternal />}
    </div>
  );
}

function ThreadItem({ thread, orderId, readOnly, onSaved }: { thread: Thread; orderId: string; readOnly?: boolean; onSaved: (t: Thread) => void }) {
  const [replying, setReplying] = useState(false);
  const internal = thread.visibility === "internal";
  return (
    <li className={`${s.commentThread} ${internal ? s.commentInternal : ""}`}>
      <Entry entry={thread} />
      {internal ? <PrivateTag>Internal note</PrivateTag> : thread.awaiting_reply && <Badge tone="warning">Awaiting your reply</Badge>}
      {thread.replies.length > 0 && (
        <ol className={s.commentReplies}>
          {thread.replies.map((r) => (
            <li key={r.id}>
              <Entry entry={r} />
            </li>
          ))}
        </ol>
      )}
      {!readOnly &&
        (replying ? (
          <Composer
            orderId={orderId}
            target={{ parent_id: thread.id }}
            label={internal ? "Reply (internal)" : "Reply (the customer will see this)"}
            onSaved={(t) => {
              onSaved(t);
              setReplying(false);
            }}
            onCancel={() => setReplying(false)}
          />
        ) : (
          <div>
            <button type="button" className={s.textButton} onClick={() => setReplying(true)}>
              Reply
            </button>
          </div>
        ))}
    </li>
  );
}

function Entry({ entry }: { entry: CommentEntry }) {
  return (
    <div className={s.comment}>
      <span className={s.commentHead}>
        <span className={s.commentAuthor}>{entry.author.is_me ? "You" : entry.author.name}</span>
        <span>{entry.author.type === "customer" ? "Customer" : "Studio"}</span>
        <time dateTime={entry.created_at}>{dateTime(entry.created_at)}</time>
      </span>
      {entry.body && <p className={s.body}>{entry.body}</p>}
      <AttachmentList items={entry.attachments} />
    </div>
  );
}

type Target = { context_type?: CommentContextType; context_id?: string; version?: number; parent_id?: string };

function Composer({ orderId, target, label, onSaved, onCancel, allowInternal }: { orderId: string; target: Target; label: string; onSaved: (t: Thread) => void; onCancel?: () => void; allowInternal?: boolean }) {
  const text = useErrorText();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [visibility, setVisibility] = useState<"customer" | "internal">("customer");
  // One key per draft, kept across retries, so a double submit posts once.
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!body.trim() && files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const { comment } = await api<{ comment: Thread }>(`/orders/${orderId}/comments`, {
        body: { ...target, body: body.trim(), client_key: key, attachment_ids: files.map((f) => f.id), ...(allowInternal ? { visibility } : {}) },
      });
      onSaved(comment);
      toast(comment.visibility === "internal" ? "Internal note saved" : target.parent_id ? "Reply sent to the customer" : "Comment shared with the customer");
      setBody("");
      setFiles([]);
      setKey(newKey());
    } catch (err) {
      setError(err instanceof ApiError && err.code === NETWORK_ERROR ? "You’re offline. Your comment is still here; try again." : `${text(err)} Your comment is still here.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={s.stackTight}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextArea label={label} value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={4000} />
      {allowInternal && (
        <Segmented
          label="Who can see this comment"
          size="sm"
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: "customer", label: "Shared with customer" },
            { value: "internal", label: "Internal note" },
          ]}
        />
      )}
      {error && (
        <p className={s.fieldError} role="alert">
          {error}
        </p>
      )}
      <div className={s.rowBetween}>
        <FilePicker orderId={orderId} value={files} onChange={setFiles} />
        <span className={s.row}>
          {onCancel && (
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" loading={busy} loadingLabel="Posting…" disabled={!body.trim() && files.length === 0}>
            {target.parent_id ? "Reply" : "Comment"}
          </Button>
        </span>
      </div>
    </form>
  );
}
