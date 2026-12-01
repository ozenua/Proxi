"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { api, ApiError } from "@/lib/api";
import { CURRENCIES, DATE_FORMATS, timeZoneOptions, type SetupState } from "@/lib/setup";
import { useSetup } from "../../SetupProvider";
import { StepHeading } from "../StepHeading";
import s from "../setup.module.css";

const NEXT = "/setup/done";

export function PreferencesStep() {
  const router = useRouter();
  const { setup, update } = useSetup();
  const b = setup.business;
  const [currency, setCurrency] = useState(b.currency);
  const [timeZone, setTimeZone] = useState(b.time_zone);
  const [dateFormat, setDateFormat] = useState(b.date_format);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const zones = useMemo(() => timeZoneOptions(b.time_zone), [b.time_zone]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setErrors({});
    setPending(true);
    try {
      update(
        await api<SetupState>("/workspace/setup/preferences", {
          method: "PUT",
          body: { currency, time_zone: timeZone, date_format: dateFormat },
        }),
      );
      router.push(NEXT);
    } catch (err) {
      setPending(false);
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") setErrors(err.fields);
      else setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className={s.stack}>
      <StepHeading>Workspace preferences</StepHeading>
      {formError && <Alert title="We couldn’t save your preferences">{formError}</Alert>}
      <div className={s.fields}>
        <div>
          <Select label="Currency" value={currency} options={CURRENCIES} onChange={setCurrency} invalid={!!errors.currency} errorId="currency-error" />
          <FieldError id="currency-error">{errors.currency}</FieldError>
        </div>
        <div>
          <Select label="Time zone" value={timeZone} options={zones} onChange={setTimeZone} invalid={!!errors.time_zone} errorId="tz-error" />
          <FieldError id="tz-error">{errors.time_zone}</FieldError>
        </div>
        <div>
          <Select label="Date format" value={dateFormat} options={DATE_FORMATS} onChange={setDateFormat} invalid={!!errors.date_format} errorId="date-error" />
          <FieldError id="date-error">{errors.date_format}</FieldError>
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
