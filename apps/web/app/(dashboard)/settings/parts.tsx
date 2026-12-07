"use client";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { ApiError } from "@/lib/api";
import { savedLabel, type SectionKey } from "@/lib/settings";
import { useSettings } from "./SettingsShell";
import s from "./settings.module.css";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * One section's form state (dev notes §7 "Save pattern"): Save is enabled
 * only when something changed, unsaved changes show in the menu, and a failed
 * save keeps what was typed.
 */
export function useSectionForm<T>(key: SectionKey, saved: T, describe?: (value: T, saved: T) => string) {
  const { setDirty } = useSettings();
  const toast = useToast();
  const [value, setValue] = useState(saved);
  const [base, setBase] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const dirty = !same(value, base);

  useEffect(() => {
    setDirty(key, dirty, dirty && describe ? describe(value, base) : undefined);
  }, [key, dirty, value, base, describe, setDirty]);
  useEffect(() => () => setDirty(key, false), [key, setDirty]);

  const set = useCallback(<K extends keyof T>(field: K, v: T[K]) => {
    setValue((cur) => ({ ...cur, [field]: v }));
    setErrors((e) => {
      if (!((field as string) in e)) return e;
      const next = { ...e };
      delete next[field as string];
      return next;
    });
  }, []);

  async function save(request: (v: T) => Promise<T>, message = "Changes saved.") {
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const next = await request(value);
      setBase(next);
      setValue(next);
      setSavedAt(Date.now());
      toast(message);
      return next;
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") setErrors(err.fields);
      else setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      return null;
    } finally {
      setSaving(false);
    }
  }

  return { value, setValue, set, base, dirty, errors, formError, saving, savedAt, save, discard: () => (setValue(base), setErrors({}), setFormError(null)) };
}

/** Card with a heading and optional description (Figma "Card header"). */
export function Panel({ title, lead, children, action, tone }: { title: ReactNode; lead?: ReactNode; children?: ReactNode; action?: ReactNode; tone?: "danger" | "muted" }) {
  const id = useId();
  return (
    <section className={`${s.card} ${tone === "danger" ? s.cardDanger : tone === "muted" ? s.cardMuted : ""}`} aria-labelledby={id}>
      <div className={s.cardHeader}>
        <div className={s.cardHeading}>
          <h2 id={id} className={s.cardTitle}>
            {title}
          </h2>
          {lead && <p className={s.cardLead}>{lead}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Footer with the save state and actions (Figma "Section footer"). */
export function SaveBar({ form, onSave, updatedAt, extra }: { form: { dirty: boolean; saving: boolean; savedAt: number | null; discard: () => void; formError: string | null }; onSave: () => void; updatedAt?: string; extra?: ReactNode }) {
  return (
    <>
      {form.formError && <Alert title="We couldn’t save your changes">{form.formError} What you typed is still here.</Alert>}
      <div className={s.footer}>
        {extra ? <div className={s.footerExtra}>{extra}</div> : null}
        <p className={`${s.footerStatus} ${form.dirty ? s.footerDirty : ""}`} role="status">
          {form.saving ? "Saving…" : form.dirty ? "You have unsaved changes" : savedLabel(form.savedAt, updatedAt)}
        </p>
        {form.dirty && !form.saving && (
          <Button type="button" variant="ghost" size="sm" onClick={form.discard}>
            Discard
          </Button>
        )}
        <Button type="button" size="sm" onClick={onSave} disabled={!form.dirty} loading={form.saving} loadingLabel="Saving…">
          Save changes
        </Button>
      </div>
    </>
  );
}

/** On/off switch with its label on the left (Figma "Show to customers", notification rows). */
export function Switch({ checked, onChange, label, hideLabel, disabled, describedBy }: { checked: boolean; onChange: (v: boolean) => void; label: string; hideLabel?: boolean; disabled?: boolean; describedBy?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={hideLabel ? label : undefined} aria-describedby={describedBy} disabled={disabled} className={s.switch} onClick={() => onChange(!checked)}>
      {!hideLabel && <span className={`${s.switchLabel} ${checked ? "" : s.switchOff}`}>{label}</span>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={checked ? "/icons/toggle-on.svg" : "/icons/toggle-off.svg"} alt="" width={40} height={25} />
    </button>
  );
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

/** Photo/logo row: avatar, hint, Change and Remove. Uploads straight away (not part of Save). */
export function ImageRow({ label, shape = "round", url, fallback, upload, remove }: { label: string; shape?: "round" | "square"; url: string | null; fallback: string; upload: (file: File) => Promise<void>; remove: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<File | null>(null);
  const errorId = useId();

  async function send(file: File) {
    setError(null);
    if (!IMAGE_TYPES.includes(file.type)) return setError("Upload failed — use a JPG, PNG or WebP image");
    if (file.size > MAX_BYTES) return setError("Upload failed — file is larger than 2 MB");
    setBusy("upload");
    try {
      await upload(file);
      setRetry(null);
    } catch (err) {
      setRetry(file);
      setError(`Upload failed — ${err instanceof ApiError ? err.message.replace(/\.$/, "") : "please try again"}`);
    } finally {
      setBusy(null);
    }
  }

  async function onRemove() {
    setError(null);
    setBusy("remove");
    try {
      await remove();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn’t remove it. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={s.imageRow}>
      <span className={`${s.avatar} ${shape === "square" ? s.avatarSquare : ""}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt="" /> : fallback}
      </span>
      <div className={s.imageText}>
        <span className={s.imageLabel}>{label}</span>
        <span className={error ? s.imageError : s.imageHint} id={errorId} role={error ? "alert" : undefined}>
          {busy === "upload" ? "Uploading…" : busy === "remove" ? "Removing…" : (error ?? "JPG, PNG or WebP, up to 2 MB")}
        </span>
      </div>
      <input ref={input} type="file" accept={IMAGE_TYPES.join(",")} className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => (e.target.files?.[0] && send(e.target.files[0]), (e.target.value = ""))} />
      <div className={s.imageActions}>
        {retry ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => send(retry)} disabled={!!busy}>
            Try again
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()} disabled={!!busy} aria-describedby={errorId}>
            {url ? `Change ${label.toLowerCase().includes("logo") ? "logo" : "photo"}` : `Upload ${label.toLowerCase().includes("logo") ? "logo" : "photo"}`}
          </Button>
        )}
        {url && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove} disabled={!!busy}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

export function Field({ error, id, children }: { error?: string; id: string; children: ReactNode }) {
  return (
    <div className={s.fieldWrap}>
      {children}
      <FieldError id={id}>{error}</FieldError>
    </div>
  );
}
