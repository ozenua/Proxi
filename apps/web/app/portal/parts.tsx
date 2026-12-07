"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";
import type { Attachment } from "@/lib/portal";
import { formatBytes } from "@/lib/setup";
import { usePortal } from "./PortalProvider";
import s from "./portal.module.css";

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

/** Load one portal endpoint; session errors end the portal through the provider. */
export function useLoad<T>(path: string) {
  const { handleError } = usePortal();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (err) {
      setError(handleError(err));
    }
  }, [path, handleError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, error, reload };
}

/** Run a mutation with a busy flag and a friendly error. */
export function useAction() {
  const { handleError, refresh } = usePortal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setBusy(true);
      setError(null);
      setFields({});
      try {
        const out = await fn();
        void refresh();
        return out;
      } catch (err) {
        setError(handleError(err));
        if (err instanceof ApiError) setFields(err.fields);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [handleError, refresh],
  );

  return { run, busy, error, fields, setError };
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p className={s.small} role="status">
      {label}
    </p>
  );
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className={s.col}>
      <Alert title="We couldn’t load this">{message}</Alert>
      <div>
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={s.empty}>
      <p className={s.display}>{title}</p>
      {children && <p className={s.muted}>{children}</p>}
    </div>
  );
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

const ACCEPT = "image/png,image/jpeg,image/webp,application/pdf";
const MAX = 10 * 1024 * 1024;

/**
 * Upload-first attachments (BE-07): each file is uploaded as soon as it is
 * picked, then its id is sent with the message or request.
 */
export function FilePicker({ value, onChange, label = "Attach files" }: { value: Attachment[]; onChange: (next: Attachment[]) => void; label?: string }) {
  const { handleError } = usePortal();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    const added: Attachment[] = [];
    for (const file of Array.from(files)) {
      if (!ACCEPT.split(",").includes(file.type)) {
        setError(`${file.name}: upload a PNG, JPG, WebP or PDF file.`);
        continue;
      }
      if (file.size > MAX) {
        setError(`${file.name} is larger than 10 MB.`);
        continue;
      }
      try {
        const { attachment } = await api<{ attachment: Attachment }>("/customer-portal/files", { raw: file, headers: { "X-File-Name": encodeURIComponent(file.name) } });
        added.push(attachment);
      } catch (err) {
        setError(handleError(err));
      }
    }
    onChange([...value, ...added]);
    setUploading(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div className={s.picker}>
      <div className={s.row}>
        <Button type="button" variant="secondary" size="sm" loading={uploading} loadingLabel="Uploading…" onClick={() => input.current?.click()}>
          {label}
        </Button>
        <span className={s.small}>PNG, JPG, WebP or PDF · up to 10 MB</span>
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
