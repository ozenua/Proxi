"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api, ApiError } from "@/lib/api";
import { BUSINESS_CATEGORIES, type SetupState } from "@/lib/setup";
import { useSetup } from "../../SetupProvider";
import { StepHeading } from "../StepHeading";
import s from "../setup.module.css";

const DEFAULT_DIAL_CODE = "+234 ";
const NEXT = "/setup/brand";

type Fields = { category: string; description: string; phone: string; website: string };

export function BusinessProfileStep() {
  const router = useRouter();
  const { setup, update } = useSetup();
  const b = setup.business;
  const [values, setValues] = useState<Fields>({
    category: b.category ?? "",
    description: b.description ?? "",
    phone: b.phone ?? "",
    website: b.website ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const set = (key: keyof Fields) => (value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  function validate(): typeof errors {
    const e: typeof errors = {};
    if (!values.category) e.category = "Choose a business category.";
    if (!values.description.trim()) e.description = "Tell customers what your business does.";
    const phone = values.phone.trim();
    if (!phone || phone === DEFAULT_DIAL_CODE.trim()) e.phone = "Enter a phone number.";
    return e;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const local = validate();
    setErrors(local);
    if (Object.keys(local).length) return focusFirstError();

    setPending(true);
    try {
      const next = await api<SetupState>("/workspace/setup/business-profile", {
        method: "PUT",
        body: { category: values.category, description: values.description, phone: values.phone, website: values.website || null },
      });
      update(next);
      router.push(NEXT);
    } catch (err) {
      setPending(false);
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        setErrors(err.fields as typeof errors);
        focusFirstError();
      } else {
        setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      }
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className={s.stack}>
      <StepHeading>Business profile</StepHeading>
      {formError && <Alert title="We couldn’t save your business profile">{formError}</Alert>}
      <div className={s.fields}>
        <div>
          <Select
            label="Business category"
            value={values.category || null}
            options={BUSINESS_CATEGORIES.map((c) => ({ value: c, label: c }))}
            onChange={set("category")}
            invalid={!!errors.category}
            errorId="category-error"
          />
          <FieldError id="category-error">{errors.category}</FieldError>
        </div>
        <div>
          <TextArea
            label="Description"
            name="description"
            maxLength={500}
            value={values.description}
            onChange={(e) => set("description")(e.target.value)}
            invalid={!!errors.description}
            errorId="description-error"
          />
          <FieldError id="description-error">{errors.description}</FieldError>
        </div>
        <div>
          <TextField
            label="Phone number"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={values.phone}
            onFocus={() => !values.phone && set("phone")(DEFAULT_DIAL_CODE)}
            onBlur={() => values.phone.trim() === DEFAULT_DIAL_CODE.trim() && set("phone")("")}
            onChange={(e) => set("phone")(e.target.value)}
            invalid={!!errors.phone}
            errorId="phone-error"
          />
          <FieldError id="phone-error">{errors.phone}</FieldError>
        </div>
        <div>
          <TextField
            label="Business website (optional)"
            name="website"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={values.website}
            onChange={(e) => set("website")(e.target.value)}
            invalid={!!errors.website}
            errorId="website-error"
          />
          <FieldError id="website-error">{errors.website}</FieldError>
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

function focusFirstError() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
