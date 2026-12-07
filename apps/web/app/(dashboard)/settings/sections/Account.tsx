"use client";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { PhoneField, emptyPhone, toPhone } from "@/components/ui/PhoneField";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { initials } from "@/lib/setup";
import { longDate, type AccountSettings } from "@/lib/settings";
import { useWorkspace } from "../../DashboardProvider";
import { Field, ImageRow, Panel, SaveBar, useSectionForm } from "../parts";
import { useSettings } from "../SettingsShell";
import s from "../settings.module.css";

type Form = { full_name: string; phone: { dial: string; number: string }; email: string };

const toForm = (a: AccountSettings): Form => ({ full_name: a.full_name, phone: a.phone ?? emptyPhone(), email: a.pending_email ?? a.email });

/** Settings → My account (Figma "Settings — My account"). */
export function Account() {
  const { data, patch } = useSettings();
  const { update } = useWorkspace();
  const account = data.account;
  const form = useSectionForm<Form>("account", toForm(account), (v, b) => (v.full_name !== b.full_name ? "You changed your full name." : v.email !== b.email ? "You changed your email address." : "You changed your phone number."));
  const v = form.value;

  function apply(next: AccountSettings) {
    patch("account", next);
    update({ user: { first_name: next.first_name, last_name: next.last_name, photo_url: next.photo_url } });
  }

  async function onSave() {
    await form.save(async (value) => {
      const next = await api<AccountSettings & { email_verification_sent: boolean }>("/settings/account", { method: "PUT", body: { full_name: value.full_name, phone: toPhone(value.phone), email: value.email } });
      apply(next);
      return toForm(next);
    }, "Account updated successfully.");
  }

  async function cancelEmail() {
    const next = await api<AccountSettings>("/settings/account/email/cancel", { body: {} });
    apply(next);
    form.setValue((cur) => ({ ...cur, email: next.email }));
  }

  return (
    <>
      <Panel title="Profile information" lead="Your personal login details. Customers never see this.">
        <ImageRow
          label="Profile photo"
          url={account.photo_url}
          fallback={initials(account.full_name)}
          upload={async (file) => apply(await api<AccountSettings>("/settings/account/photo", { method: "PUT", raw: file }))}
          remove={async () => apply(await api<AccountSettings>("/settings/account/photo", { method: "DELETE" }))}
        />
        <div className={s.row2}>
          <Field id="full-name-error" error={form.errors.full_name}>
            <TextField label="Full name" value={v.full_name} onChange={(e) => form.set("full_name", e.target.value)} invalid={!!form.errors.full_name} errorId="full-name-error" autoComplete="name" />
          </Field>
          <Field id="phone-error" error={form.errors.phone}>
            <PhoneField label="Phone number (optional)" value={v.phone} onChange={(p) => form.set("phone", p)} invalid={!!form.errors.phone} errorId="phone-error" />
          </Field>
        </div>
        <Field id="email-error" error={form.errors.email}>
          <TextField label="Email address" type="email" value={v.email} onChange={(e) => form.set("email", e.target.value)} invalid={!!form.errors.email} errorId="email-error" autoComplete="email" />
        </Field>
        {form.dirty && v.email.trim().toLowerCase() !== account.email && v.email.trim().toLowerCase() !== account.pending_email && (
          <p className={s.hint}>We’ll email a confirmation link to the new address when you save. You keep signing in with {account.email} until you confirm.</p>
        )}
        {account.pending_email && (
          <Notice
            tone="info"
            title="Verify your new email"
            actions={
              <Button type="button" variant="ghost" size="sm" onClick={cancelEmail}>
                Keep {account.email}
              </Button>
            }
          >
            We sent a link to {account.pending_email}. Your login email stays {account.email} until you confirm.
          </Notice>
        )}
      </Panel>

      <Panel title="Account information">
        <div className={s.row2}>
          <TextField label="Member since" value={longDate(account.member_since)} disabled readOnly />
          <TextField label="Account status" value="Active" disabled readOnly />
        </div>
      </Panel>

      <SaveBar form={form} onSave={onSave} />
    </>
  );
}
