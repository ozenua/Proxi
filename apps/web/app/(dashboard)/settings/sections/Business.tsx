"use client";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { BUSINESS_CATEGORIES, initials, type SetupState } from "@/lib/setup";
import type { BusinessSettings } from "@/lib/settings";
import { useWorkspace } from "../../DashboardProvider";
import { Field, ImageRow, Panel, SaveBar, Switch, useSectionForm } from "../parts";
import { useSettings } from "../SettingsShell";
import s from "../settings.module.css";

type Form = Omit<BusinessSettings, "logo_url" | "updated_at">;
type Contact = { key: "contact_email" | "phone" | "address" | "website" | "instagram"; show: "show_email" | "show_phone" | "show_address" | "show_website" | "show_instagram"; label: string; type?: string; autoComplete?: string };

const CONTACTS: Contact[] = [
  { key: "contact_email", show: "show_email", label: "Business email", type: "email", autoComplete: "email" },
  { key: "phone", show: "show_phone", label: "Business phone", type: "tel", autoComplete: "tel" },
  { key: "address", show: "show_address", label: "Business address", autoComplete: "street-address" },
  { key: "website", show: "show_website", label: "Website", type: "url", autoComplete: "url" },
  { key: "instagram", show: "show_instagram", label: "Instagram" },
];

const toForm = ({ logo_url: _l, updated_at: _u, ...rest }: BusinessSettings): Form => rest;
const text = (v: string | null) => v ?? "";

/** Settings → Business profile, with a live customer preview (Figma "Settings — Business profile"). */
export function Business() {
  const { data, patch } = useSettings();
  const { update } = useWorkspace();
  const b = data.business;
  const form = useSectionForm<Form>("business", toForm(b), () => "You changed your business profile.");
  const v = form.value;

  async function onSave() {
    await form.save(async (value) => {
      const next = await api<BusinessSettings>("/settings/business", { method: "PUT", body: value });
      patch("business", next);
      update({ business: { name: next.name, display_name: next.name, category: next.category, brand_color: next.brand_color } });
      return toForm(next);
    }, "Business profile saved.");
  }

  async function logo(request: Promise<SetupState>) {
    const setup = await request;
    patch("business", { ...b, logo_url: setup.business.logo?.url ?? null });
    update({ business: { logo: setup.business.logo } });
  }

  const hidden = CONTACTS.filter((c) => v[c.key] && !v[c.show]).map((c) => c.label.replace("Business ", ""));

  return (
    <>
      <div className={s.withAside}>
        <div className={s.stack}>
          <Panel title="Business identity" lead="Separate from your personal account.">
            <ImageRow
              label="Business logo"
              shape="square"
              url={b.logo_url}
              fallback={initials(b.name)}
              upload={(file) => logo(api<SetupState>("/workspace/logo", { method: "PUT", raw: file, headers: { "X-File-Name": encodeURIComponent(file.name) } }))}
              remove={() => logo(api<SetupState>("/workspace/logo", { method: "DELETE" }))}
            />
            <div className={s.row2}>
              <Field id="biz-name-error" error={form.errors.name}>
                <TextField label="Business name" value={v.name} onChange={(e) => form.set("name", e.target.value)} invalid={!!form.errors.name} errorId="biz-name-error" autoComplete="organization" />
              </Field>
              <Field id="category-error" error={form.errors.category}>
                <Select label="Specialty" value={v.category} options={BUSINESS_CATEGORIES.map((c) => ({ value: c, label: c }))} onChange={(c) => form.set("category", c)} invalid={!!form.errors.category} errorId="category-error" />
              </Field>
            </div>
            <Field id="description-error" error={form.errors.description}>
              <TextArea label="Description" rows={3} maxLength={500} value={text(v.description)} onChange={(e) => form.set("description", e.target.value)} invalid={!!form.errors.description} errorId="description-error" />
            </Field>
            <div className={s.row2}>
              <Field id="location-error" error={form.errors.location}>
                <TextField label="Location" value={text(v.location)} onChange={(e) => form.set("location", e.target.value)} invalid={!!form.errors.location} errorId="location-error" />
              </Field>
              <Field id="color-error" error={form.errors.brand_color}>
                <TextField
                  label="Brand colour (optional)"
                  value={text(v.brand_color)}
                  onChange={(e) => form.set("brand_color", e.target.value)}
                  invalid={!!form.errors.brand_color}
                  errorId="color-error"
                  trailing={<span className={s.swatch} style={{ background: /^#[0-9a-f]{6}$/i.test(v.brand_color ?? "") ? v.brand_color! : "transparent" }} aria-hidden="true" />}
                />
              </Field>
            </div>
          </Panel>

          <Panel title="Contact details" lead="Choose what customers see in their order portal. New details start as Business only.">
            {CONTACTS.map((c) => (
              <div key={c.key} className={s.contactRow}>
                <Field id={`${c.key}-error`} error={form.errors[c.key]}>
                  <TextField label={c.label} type={c.type} autoComplete={c.autoComplete} value={text(v[c.key])} onChange={(e) => form.set(c.key, e.target.value)} invalid={!!form.errors[c.key]} errorId={`${c.key}-error`} />
                </Field>
                <Switch checked={v[c.show]} onChange={(on) => form.set(c.show, on)} label={v[c.show] ? "Visible to customers" : "Business only"} />
              </div>
            ))}
          </Panel>
        </div>

        <aside className={s.preview} aria-label="Customer preview">
          <p className={s.previewLabel}>Customer preview</p>
          <div className={s.previewCard}>
            <span className={s.previewLogo} style={v.brand_color && /^#[0-9a-f]{6}$/i.test(v.brand_color) ? { background: v.brand_color } : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {b.logo_url ? <img src={b.logo_url} alt="" /> : initials(v.name || b.name)}
            </span>
            <p className={s.previewName}>{v.name || "Your business"}</p>
            {v.description && <p className={s.previewText}>{v.description}</p>}
            {CONTACTS.filter((c) => v[c.show] && v[c.key]).map((c) => (
              <p key={c.key} className={s.previewLine}>
                {c.key === "website" ? text(v.website).replace(/^https?:\/\//, "").replace(/\/$/, "") : v[c.key]}
              </p>
            ))}
          </div>
          <p className={s.previewNote}>
            {hidden.length ? `${hidden.join(" and ")} ${hidden.length === 1 ? "is" : "are"} hidden (Business only). ` : ""}Sample view — no real customer shown.
          </p>
        </aside>
      </div>
      <SaveBar form={form} onSave={onSave} updatedAt={b.updated_at} />
    </>
  );
}
