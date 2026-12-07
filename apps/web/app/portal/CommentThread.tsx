"use client";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/TextArea";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError, NETWORK_ERROR } from "@/lib/api";
import { clientKey, dateTime, type Attachment, type CommentContextType, type CommentEntry, type CommentThread as Thread } from "@/lib/portal";
import { usePortal } from "./PortalProvider";
import { AttachmentList, FilePicker, Loading, useLoad, usePolling } from "./parts";
import s from "./portal.module.css";

type Props = {
  contextType: CommentContextType;
  contextId?: string;
  version?: number;
  /** Shown in the empty state and composer, e.g. "this design". */
  subject: string;
};

/**
 * Comments on one thing in the customer's order: the order, a garment, a
 * design version or a fitting. Everything here is shared with the designer.
 * Updates by polling while the page is visible.
 */
export function CommentThread({ contextType, contextId, version, subject }: Props) {
  const { overview, handleError, preview } = usePortal();
  const query = new URLSearchParams({ context_type: contextType, ...(contextId ? { context_id: contextId } : {}), ...(version ? { version: String(version) } : {}) });
  const path = `/customer-portal/comments?${query}`;
  const { data, setData, error, reload } = useLoad<{ comments: Thread[] }>(path);
  const poll = useCallback(async () => {
    try {
      setData(await api<{ comments: Thread[] }>(path));
    } catch (err) {
      if (!(err instanceof ApiError && err.code === NETWORK_ERROR)) handleError(err);
    }
  }, [path, setData, handleError]);
  usePolling(poll, 15000, Boolean(data));

  if (error) {
    return (
      <p className={s.fieldError} role="alert">
        Comments couldn’t load.{" "}
        <button type="button" className={s.textButton} onClick={() => void reload()}>
          Try again
        </button>
      </p>
    );
  }
  if (!data) return <Loading label="Loading comments…" />;

  const upsert = (t: Thread) => setData((d) => (d ? { comments: d.comments.some((x) => x.id === t.id) ? d.comments.map((x) => (x.id === t.id ? t : x)) : [...d.comments, t] } : d));
  const designer = overview.business.name;

  return (
    <div className={s.col} style={{ gap: 14 }}>
      {data.comments.length === 0 ? (
        <p className={s.muted}>No comments yet. Anything you write here stays with {subject}, so {designer} sees exactly what it’s about.</p>
      ) : (
        <ol className={s.comments} aria-label="Comments">
          {data.comments.map((t) => (
            <ThreadItem key={t.id} thread={t} designer={designer} readOnly={preview} onSaved={upsert} />
          ))}
        </ol>
      )}
      {!preview && <Composer target={{ context_type: contextType, context_id: contextId, version }} label={`Comment on ${subject}`} onSaved={upsert} />}
    </div>
  );
}

function ThreadItem({ thread, designer, readOnly, onSaved }: { thread: Thread; designer: string; readOnly: boolean; onSaved: (t: Thread) => void }) {
  const [replying, setReplying] = useState(false);
  return (
    <li className={s.commentThread}>
      <Entry entry={thread} designer={designer} />
      {thread.replies.length > 0 && (
        <ol className={s.commentReplies}>
          {thread.replies.map((r) => (
            <li key={r.id}>
              <Entry entry={r} designer={designer} />
            </li>
          ))}
        </ol>
      )}
      {!readOnly &&
        (replying ? (
          <Composer
            target={{ parent_id: thread.id }}
            label="Your reply"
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

function Entry({ entry, designer }: { entry: CommentEntry; designer: string }) {
  return (
    <div className={s.comment}>
      <span className={s.commentHead}>
        <span className={s.commentAuthor}>{entry.author.is_me ? "You" : entry.author.type === "designer" ? designer : entry.author.name}</span>
        <time dateTime={entry.created_at}>{dateTime(entry.created_at)}</time>
      </span>
      {entry.body && <p className={s.commentBody}>{entry.body}</p>}
      <AttachmentList items={entry.attachments} />
    </div>
  );
}

type Target = { context_type?: CommentContextType; context_id?: string; version?: number; parent_id?: string };

function Composer({ target, label, onSaved, onCancel }: { target: Target; label: string; onSaved: (t: Thread) => void; onCancel?: () => void }) {
  const { handleError } = usePortal();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [key, setKey] = useState(clientKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!body.trim() && files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const { comment } = await api<{ comment: Thread }>("/customer-portal/comments", {
        body: { ...target, body: body.trim(), client_key: key, attachment_ids: files.map((f) => f.id) },
      });
      onSaved(comment);
      toast(target.parent_id ? "Reply posted" : "Comment posted");
      setBody("");
      setFiles([]);
      setKey(clientKey());
    } catch (err) {
      setError(err instanceof ApiError && err.code === NETWORK_ERROR ? "You’re offline. Your comment is still here — try again." : `${handleError(err)} Your comment is still here.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={s.col}
      style={{ gap: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextArea label={label} value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={4000} />
      {error && (
        <p className={s.fieldError} role="alert">
          {error}
        </p>
      )}
      <div className={s.spread}>
        <FilePicker value={files} onChange={setFiles} label="Add photo" />
        <span className={s.row}>
          {onCancel && (
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" loading={busy} loadingLabel="Posting…" disabled={!body.trim() && files.length === 0}>
            {target.parent_id ? "Reply" : "Post comment"}
          </Button>
        </span>
      </div>
    </form>
  );
}
