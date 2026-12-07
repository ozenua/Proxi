"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";
import { formatBytes } from "@/lib/setup";
import type { Attachment } from "@/lib/workspace";
import s from "./workspace.module.css";

/** Turns API errors into a sentence; a lost session goes to /login. */
export function useErrorText() {
  const router = useRouter();
  return useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return "Your session ended. Sign in again.";
      }
      return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
    },
    [router],
  );
}

/**
 * Run `tick` every `ms` while the page is visible (live updates without a
 * realtime service). Pauses in background tabs and runs once on return.
 */
export function usePolling(tick: () => void | Promise<void>, ms: number, enabled = true) {
  const fn = useRef(tick);
  fn.current = tick;
  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    const run = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        await fn.current();
      } catch {
        /* the next tick retries */
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void run(), ms);
    const onVisible = () => document.visibilityState === "visible" && void run();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, enabled]);
}

/** Load one workspace endpoint (null path = wait). Keeps the last data while reloading. */
export function useLoad<T>(path: string | null) {
  const text = useErrorText();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (err) {
      setError({ message: text(err), status: err instanceof ApiError ? err.status : 0 });
    }
  }, [path, text]);

  useEffect(() => {
    setData(null);
    setError(null);
    void reload();
  }, [reload]);

  return { data, setData, error, reload };
}

/** Run a mutation: busy flag, field errors, and the entered data stays put on failure. */
export function useAction(onDone?: () => void) {
  const text = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [code, setCode] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, unknown>>({});

  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setBusy(true);
      setError(null);
      setFields({});
      setCode(null);
      try {
        const out = await fn();
        onDone?.();
        return out;
      } catch (err) {
        setError(text(err));
        if (err instanceof ApiError) {
          setFields(err.fields);
          setCode(err.code);
          setDetails(err.details);
        }
        return null;
      } finally {
        setBusy(false);
      }
    },
    [text, onDone],
  );

  const reset = useCallback(() => {
    setError(null);
    setFields({});
    setCode(null);
  }, []);

  return { run, busy, error, fields, code, details, reset };
}

export function Skeleton({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div className={s.skeletonList} aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={s.skeletonRow} />
      ))}
    </div>
  );
}

export function LoadError({ message, retry, title = "We couldn’t load this" }: { message: string; retry?: () => void; title?: string }) {
  return (
    <div className={s.stack}>
      <Alert title={title}>{message}</Alert>
      {retry && (
        <div>
          <Button variant="secondary" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      <p className={s.emptyTitle}>{title}</p>
      {children && <p className={s.emptyBody}>{children}</p>}
      {action}
    </div>
  );
}

export function Card({ title, action, children, id, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; id?: string; className?: string }) {
  return (
    <section className={`${s.card} ${className ?? ""}`} aria-labelledby={id && title ? `${id}-title` : undefined} id={id}>
      {(title || action) && (
        <div className={s.cardHead}>
          {title && (
            <h2 id={id ? `${id}-title` : undefined} className={s.cardTitle}>
              {title}
            </h2>
          )}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** Clear privacy label used next to internal-only fields. */
export function PrivateTag({ children = "Private" }: { children?: ReactNode }) {
  return <span className={s.privateTag}>{children}</span>;
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div className={s.progress} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

export function AttachmentList({ items }: { items: Attachment[] }) {
  if (!items.length) return null;
  return (
    <ul className={s.files}>
      {items.map((a) => (
        <li key={a.id}>
          <a href={a.url} target="_blank" rel="noreferrer" className={s.file}>
            {a.mime.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.url} alt="" />
            ) : (
              <span className={s.fileIcon}>PDF</span>
            )}
            <span className={s.fileName}>{a.file_name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export const ACCEPT = "image/png,image/jpeg,image/webp,application/pdf";
export const MAX_UPLOAD = 10 * 1024 * 1024;

export function checkFile(file: File) {
  if (!ACCEPT.split(",").includes(file.type)) return `${file.name}: upload a PNG, JPG, WebP or PDF file.`;
  if (file.size > MAX_UPLOAD) return `${file.name} is larger than 10 MB.`;
  return null;
}

/** Upload-first attachments for designer messages. */
export function FilePicker({ orderId, value, onChange }: { orderId: string; value: Attachment[]; onChange: (next: Attachment[]) => void }) {
  const text = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    const added: Attachment[] = [];
    for (const file of Array.from(files)) {
      const bad = checkFile(file);
      if (bad) {
        setError(bad);
        continue;
      }
      try {
        const { attachment } = await api<{ attachment: Attachment }>(`/orders/${orderId}/attachments`, { raw: file, headers: { "X-File-Name": encodeURIComponent(file.name) } });
        added.push(attachment);
      } catch (err) {
        setError(text(err));
      }
    }
    onChange([...value, ...added]);
    setUploading(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div className={s.stackTight}>
      <div className={s.row}>
        <Button type="button" variant="secondary" size="sm" loading={uploading} loadingLabel="Uploading…" onClick={() => input.current?.click()}>
          Attach files
        </Button>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => void pick(e.target.files)} />
      </div>
      {value.length > 0 && (
        <ul className={s.chips}>
          {value.map((a) => (
            <li key={a.id} className={s.chip}>
              <span>
                {a.file_name} · {formatBytes(a.size)}
              </span>
              <button type="button" aria-label={`Remove ${a.file_name}`} onClick={() => onChange(value.filter((v) => v.id !== a.id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className={s.fieldError} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Native date/time inputs styled to match the pill fields. */
export function DateInput({ label, value, onChange, type = "date", error, required }: { label: string; value: string; onChange: (v: string) => void; type?: "date" | "datetime-local"; error?: string; required?: boolean }) {
  const id = `f-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.fieldLabel}>
        {label}
      </label>
      <input id={id} type={type} className={s.input} value={value} required={required} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />
      {error && (
        <p id={`${id}-err`} className={s.fieldError} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Checkbox({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <label className={s.check}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className={s.checkHint}>{hint}</span>}
      </span>
    </label>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className={s.fieldError} role="alert">
      {message}
    </p>
  );
}
