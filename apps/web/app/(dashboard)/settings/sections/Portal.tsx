"use client";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { DEFAULT_WELCOME, PORTAL_TOGGLES, currencySymbol, type PortalDefaults } from "@/lib/settings";
import { Field, Panel, SaveBar, Switch, useSectionForm } from "../parts";
import { useSettings } from "../SettingsShell";
import s from "../settings.module.css";

const withWelcome = (p: PortalDefaults): PortalDefaults => ({ ...p, welcome: p.welcome ?? DEFAULT_WELCOME });

/** Settings → Customer portal (Figma "Settings — Customer portal"). Defaults apply to new orders only. */
export function Portal() {
  const { data, patch } = useSettings();
  const form = useSectionForm<PortalDefaults>("portal", withWelcome(data.portal), () => "You changed the customer portal defaults.");
  const v = form.value;
  const business = data.business.name;
  const welcome = (v.welcome?.trim() || DEFAULT_WELCOME).replace(/\{first name\}/gi, "Ada");

  async function onSave() {
    await form.save(async (value) => {
      const next = await api<PortalDefaults>("/settings/portal", { method: "PUT", body: value });
      patch("portal", next);
      return withWelcome(next);
    }, "Customer portal defaults saved.");
  }

  const preview: Array<[string, string, boolean]> = [
    ["Production", "Sewing", v.show_production],
    ["Designs", "2 versions", v.show_designs],
    ["Fitting", "Sat, 2 PM", v.show_fittings],
    ["Payments", `${currencySymbol(data.preferences.currency)}120,000 left`, v.show_payments],
    ["Measurements", "Shared", v.show_measurements],
  ];

  return (
    <>
      <div className={s.withAside}>
        <div className={s.stack}>
          <Panel title="Welcome message" lead="Shown at the top of every order portal. Use {first name} for the customer’s name.">
            <Field id="welcome-error" error={form.errors.welcome}>
              <TextArea label="Welcome message" rows={3} maxLength={500} value={v.welcome ?? ""} onChange={(e) => form.set("welcome", e.target.value)} invalid={!!form.errors.welcome} errorId="welcome-error" />
            </Field>
          </Panel>

          <Panel title="What customers see by default" lead="Applies to new orders only. Existing orders keep their own settings.">
            <ul className={s.settingList}>
              {PORTAL_TOGGLES.map((t) => (
                <li key={t.key} className={s.settingRow}>
                  <span className={s.settingText}>
                    <span className={s.settingLabel} id={`p-${t.key}`}>
                      {t.label}
                    </span>
                    <span className={s.settingHint}>{t.hint}</span>
                  </span>
                  <Switch hideLabel label={t.label} checked={v[t.key]} onChange={(on) => form.set(t.key, on)} />
                </li>
              ))}
            </ul>
            <p className={s.lockNote}>
              <Icon name="lock" size={14} /> Internal notes are never shown to customers.
            </p>
          </Panel>

          <Panel
            title="Business details in the portal"
            lead="Logo, name, description and contact details follow the visibility you set in Business profile."
            action={
              <ButtonLink href="/settings/business" variant="secondary" size="sm">
                Edit in Business profile
              </ButtonLink>
            }
          />

          <section className={`${s.card} ${s.cardMuted}`} aria-labelledby="links-title">
            <h2 id="links-title" className={s.inlineTitle}>
              <Icon name="link" size={18} /> Customer access links
            </h2>
            <p className={s.cardLead}>Each order has its own private link. Copy, regenerate or revoke a link — and change what that customer sees — from the order’s Customer access panel.</p>
            <Link href="/orders" className={s.textLink}>
              Go to Orders →
            </Link>
          </section>
        </div>

        <aside className={s.preview} aria-label="Portal preview">
          <p className={s.previewLabel}>Preview · sample order</p>
          <div className={s.previewCard}>
            <p className={s.previewName}>Hello, Ada.</p>
            <p className={s.previewText}>{welcome.replace(/your order/i, `your ${business} order`)}</p>
            <dl className={s.previewRows}>
              {preview.map(([label, value, shown]) => (
                <div key={label} className={s.previewRow}>
                  <dt>{label}</dt>
                  <dd className={shown ? "" : s.previewHidden}>{shown ? value : "Hidden"}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>
      </div>
      <SaveBar form={form} onSave={onSave} />
    </>
  );
}
