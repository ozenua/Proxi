"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { api, ApiError } from "@/lib/api";
import { BRAND_SWATCHES, formatBytes, initials, LOGO_MAX_BYTES, LOGO_TYPES, type SetupState } from "@/lib/setup";
import { useSetup } from "../../SetupProvider";
import { StepHeading } from "../StepHeading";
import s from "../setup.module.css";

const NEXT = "/setup/preferences";
const HEX = /^#[0-9a-fA-F]{6}$/;

export function BrandIdentityStep() {
  const router = useRouter();
  const { setup, update } = useSetup();
  const b = setup.business;
  const [displayName, setDisplayName] = useState(b.display_name ?? b.name);
  const [color, setColor] = useState(b.brand_color ?? "");
  const [errors, setErrors] = useState<{ display_name?: string; brand_color?: string; logo?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const e: typeof errors = {};
    if (!displayName.trim()) e.display_name = "Enter the name customers will see.";
    if (color && !HEX.test(color.trim())) e.brand_color = "Use a hex colour like #111111.";
    setErrors(e);
    if (e.display_name || e.brand_color) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }

    setPending(true);
    try {
      const next = await api<SetupState>("/workspace/setup/brand-identity", {
        method: "PUT",
        body: { display_name: displayName, brand_color: color.trim() || null },
      });
      update(next);
      router.push(NEXT);
    } catch (err) {
      setPending(false);
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") setErrors(err.fields);
      else setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }

  const previewName = displayName.trim() || b.name;
  const previewColor = HEX.test(color) ? color : "#111111";

  return (
    <form onSubmit={onSubmit} noValidate className={s.stack}>
      <StepHeading>Brand identity</StepHeading>
      {formError && <Alert title="We couldn’t save your brand identity">{formError}</Alert>}
      <div className={s.fields}>
        <LogoField error={errors.logo} onError={(logo) => setErrors((e) => ({ ...e, logo }))} />
        <div>
          <TextField
            label="Display name"
            name="display_name"
            autoComplete="organization"
            maxLength={80}
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              setErrors((x) => ({ ...x, display_name: undefined }));
            }}
            invalid={!!errors.display_name}
            errorId="display-name-error"
          />
          <FieldError id="display-name-error">{errors.display_name}</FieldError>
        </div>
        <div>
          <TextField
            label="Brand color (optional)"
            name="brand_color"
            spellCheck={false}
            autoCapitalize="characters"
            maxLength={7}
            value={color}
            onChange={(e) => {
              setColor(e.target.value);
              setErrors((x) => ({ ...x, brand_color: undefined }));
            }}
            invalid={!!errors.brand_color}
            errorId="brand-color-error"
            trailing={<Swatches value={color} onPick={(v) => { setColor(v); setErrors((x) => ({ ...x, brand_color: undefined })); }} />}
          />
          <FieldError id="brand-color-error">{errors.brand_color}</FieldError>
        </div>
        <div className={s.preview} aria-label="Customer portal preview">
          <span className={s.previewMark} style={{ background: previewColor }}>
            {b.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.logo.url} alt="" />
            ) : (
              initials(previewName)
            )}
          </span>
          <span className={s.previewText}>
            <span className={s.previewLabel}>Customer portal preview</span>
            <span className={s.previewTitle}>{previewName} · Your order is in production</span>
          </span>
        </div>
      </div>
      <div className={s.actions}>
        <Button loading={pending} loadingLabel="Saving…">
          Save and continue
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.push(NEXT)}>
          Skip to next
        </Button>
      </div>
    </form>
  );
}

function Swatches({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const upper = value.toUpperCase();
  const isPreset = BRAND_SWATCHES.some((sw) => sw.value === upper);
  return (
    <span className={s.swatches} role="group" aria-label="Preset colours">
      {BRAND_SWATCHES.map((sw) => (
        <button
          key={sw.value}
          type="button"
          className={s.swatch}
          style={{ background: sw.gradient }}
          aria-label={`${sw.label} ${sw.value}`}
          aria-pressed={upper === sw.value}
          onClick={() => onPick(sw.value)}
        />
      ))}
      <label
        className={s.customSwatch}
        style={!isPreset && HEX.test(value) ? { background: value, boxShadow: "0 0 0 2px #fff, 0 0 0 3.5px #000" } : undefined}
      >
        <span className="visually-hidden">Pick a custom colour</span>
        <input type="color" value={HEX.test(value) ? value.toLowerCase() : "#111111"} onChange={(e) => onPick(e.target.value.toUpperCase())} />
      </label>
    </span>
  );
}

/** Uploads immediately on pick/drop, independent of "Save and continue". */
function LogoField({ error, onError }: { error?: string; onError: (msg?: string) => void }) {
  const { setup, update } = useSetup();
  const logo = setup.business.logo;
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dims, setDims] = useState<string | null>(null);

  useEffect(() => {
    setDims(null);
  }, [logo?.url]);

  async function upload(file: File) {
    onError(undefined);
    if (!LOGO_TYPES.includes(file.type)) return onError("Upload a PNG, JPG or WebP image.");
    if (file.size > LOGO_MAX_BYTES) return onError(`That image is ${formatBytes(file.size)}. Logos can be up to 2 MB.`);
    setBusy("upload");
    try {
      update(
        await api<SetupState>("/workspace/logo", {
          method: "PUT",
          raw: file,
          headers: { "X-File-Name": encodeURIComponent(file.name) },
        }),
      );
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "We couldn’t upload your logo. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    onError(undefined);
    setBusy("remove");
    try {
      update(await api<SetupState>("/workspace/logo", { method: "DELETE" }));
      requestAnimationFrame(() => document.getElementById("logo-upload")?.focus());
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "We couldn’t remove your logo. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void upload(file);
  }

  const dropHandlers = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) void upload(file);
    },
  };

  const fileInput = (
    <input ref={inputRef} type="file" accept={LOGO_TYPES.join(",")} hidden onChange={onPick} aria-hidden="true" tabIndex={-1} />
  );

  return (
    <div>
      {logo ? (
        <div className={s.logoCard} {...dropHandlers}>
          <span className={s.logoThumb}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logo.url}
              alt="Your business logo"
              onLoad={(e) => setDims(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
            />
          </span>
          <span className={s.logoMeta}>
            <span className={s.logoName}>{logo.name ?? "Logo"}</span>
            <span className={s.logoInfo}>
              {[dims, logo.size != null && formatBytes(logo.size)].filter(Boolean).join(" · ")}
              {dims || logo.size != null ? " · " : ""}shown in your portal and emails
            </span>
            <button type="button" className={s.textButton} onClick={() => inputRef.current?.click()} disabled={!!busy} aria-busy={busy === "upload" || undefined}>
              {busy === "upload" ? "Uploading…" : "Replace"}
            </button>
          </span>
          <button type="button" className={s.iconButton} onClick={remove} disabled={!!busy} aria-label="Remove logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/trash.svg" alt="" width={20} height={20} />
          </button>
          {fileInput}
        </div>
      ) : (
        <>
          <button
            id="logo-upload"
            type="button"
            className={[s.upload, dragging && s.dragging].filter(Boolean).join(" ")}
            onClick={() => inputRef.current?.click()}
            disabled={!!busy}
            aria-busy={busy === "upload" || undefined}
            aria-describedby={error ? "logo-error" : undefined}
            {...dropHandlers}
          >
            <span className={s.uploadIcon}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={busy === "upload" ? "/icons/spinner.svg" : "/icons/gallery.svg"}
                alt=""
                width={24}
                height={24}
                className={busy === "upload" ? s.spinning : undefined}
              />
            </span>
            <span className={s.uploadText}>
              <span className={s.uploadTitle}>{busy === "upload" ? "Uploading logo…" : "Upload business logo"}</span>
              <span className={s.uploadHint}>PNG, JPG or WebP up to 2 MB. Shown in your customer portal and emails.</span>
            </span>
          </button>
          {fileInput}
        </>
      )}
      <FieldError id="logo-error">{error}</FieldError>
    </div>
  );
}
