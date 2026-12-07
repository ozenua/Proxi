"use client";
import { useMemo } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Select } from "@/components/ui/Select";
import { api } from "@/lib/api";
import { timeZoneOptions } from "@/lib/setup";
import { CURRENCY_OPTIONS, DEFAULT_PREFERENCES, LANDING_OPTIONS, TIME_FORMAT_OPTIONS, UNIT_OPTIONS, dateFormatOptions, referenceOptions, type Preferences as Prefs } from "@/lib/settings";
import { useWorkspace } from "../../DashboardProvider";
import { Field, Panel, SaveBar, useSectionForm } from "../parts";
import { useSettings } from "../SettingsShell";
import s from "../settings.module.css";

/** Settings → Workspace preferences (Figma "Settings — Workspace preferences"). */
export function Preferences() {
  const { data, patch } = useSettings();
  const { update } = useWorkspace();
  const form = useSectionForm<Prefs>("preferences", data.preferences, () => "You changed your workspace preferences.");
  const v = form.value;
  const zones = useMemo(() => timeZoneOptions(v.time_zone), [v.time_zone]);
  const dates = useMemo(() => dateFormatOptions(), []);
  const refs = useMemo(() => referenceOptions(data.business.name, v.reference_prefix), [data.business.name, v.reference_prefix]);

  async function onSave() {
    await form.save(async (value) => {
      const next = await api<Prefs>("/settings/preferences", { method: "PUT", body: value });
      patch("preferences", next);
      update({ business: { currency: next.currency, time_zone: next.time_zone, date_format: next.date_format } });
      return next;
    }, "Workspace preferences saved.");
  }

  const select = (key: keyof Prefs, label: string, options: { value: string; label: string }[]) => (
    <Field id={`${key}-error`} error={form.errors[key]}>
      <Select label={label} value={v[key]} options={options} onChange={(x) => form.set(key, x as never)} invalid={!!form.errors[key]} errorId={`${key}-error`} />
    </Field>
  );

  return (
    <>
      <Panel title="Regional settings" lead="Used for amounts, dates and appointment times across your workspace.">
        <div className={s.row2}>
          {select("currency", "Currency", CURRENCY_OPTIONS)}
          {select("time_zone", "Timezone", zones)}
          {select("date_format", "Date format", dates)}
          {select("time_format", "Time format", TIME_FORMAT_OPTIONS)}
        </div>
        <Notice tone="info" title="Changing currency only changes display">
          Existing payment records keep their original amounts and currency.
        </Notice>
      </Panel>

      <Panel title="Orders & display">
        <div className={s.row2}>
          {select("measurement_unit", "Measurement unit", UNIT_OPTIONS)}
          <div className={s.fieldWrap}>
            <Select label="Appearance" value="light" options={[{ value: "light", label: "Light" }]} onChange={() => undefined} disabled />
            <p className={s.hint}>Dark mode isn’t available yet.</p>
          </div>
          <div className={s.fieldWrap}>
            {select("reference_prefix", "Order reference format", refs)}
            <p className={s.hint}>Applies to new orders. Existing references don’t change.</p>
          </div>
          {select("landing_page", "Default landing page", LANDING_OPTIONS)}
        </div>
      </Panel>

      <SaveBar
        form={form}
        onSave={onSave}
        extra={
          <Button type="button" variant="ghost" size="sm" onClick={() => form.setValue(DEFAULT_PREFERENCES)}>
            Restore defaults
          </Button>
        }
      />
    </>
  );
}
