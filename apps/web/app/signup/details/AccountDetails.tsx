"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthHeading, AuthShell, FieldError, TextLink, authStyles as s } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button, ButtonLink } from "@/components/ui/Button";
import { PasswordStrength } from "@/components/ui/PasswordStrength";
import { TextField } from "@/components/ui/TextField";
import { api, ApiError, type AuthResult } from "@/lib/api";
import { isStrongPassword } from "@/lib/password-rules";
import { signupStore } from "@/lib/signup-store";

type Fields = { firstName: string; lastName: string; businessName: string; password: string };
type Errors = Partial<Record<keyof Fields, string>>;

const MESSAGES: Record<keyof Fields, string> = {
  firstName: "Enter your first name.",
  lastName: "Enter your last name.",
  businessName: "Enter your business name.",
  password: "Use 8+ characters with a number, upper & lower case and a symbol.",
};

function validate(f: Fields): Errors {
  const e: Errors = {};
  if (!f.firstName.trim()) e.firstName = MESSAGES.firstName;
  if (!f.lastName.trim()) e.lastName = MESSAGES.lastName;
  if (!f.businessName.trim()) e.businessName = MESSAGES.businessName;
  if (!isStrongPassword(f.password)) e.password = MESSAGES.password;
  return e;
}

export function AccountDetails() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [status, setStatus] = useState<"checking" | "ready" | "expired">("checking");
  const [fields, setFields] = useState<Fields>({ firstName: "", lastName: "", businessName: "", password: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    api<{ email: string }>("/auth/signup/ticket")
      .then(() => setStatus("ready"))
      .catch(() => setStatus("expired"));
  }, []);

  const set = (key: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setFields((f) => ({ ...f, [key]: e.target.value }));
    if (errors[key]) setErrors((x) => ({ ...x, [key]: undefined }));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const found = validate(fields);
    setErrors(found);
    const first = (Object.keys(found) as Array<keyof Fields>)[0];
    if (first) {
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setPending(true);
    try {
      await api<AuthResult>("/auth/signup/complete", { body: fields });
      signupStore.clear();
      router.replace("/workspace");
    } catch (err) {
      setPending(false);
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") setErrors(err.fields as Errors);
      else if (err instanceof ApiError && err.code === "SIGNUP_TICKET_INVALID") setStatus("expired");
      else setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }

  if (status === "checking") return null;

  if (status === "expired") {
    return (
      <AuthShell>
        <AuthHeading muted="has ended">This sign-up session</AuthHeading>
        <div className={s.body}>
          <p className={s.lead}>For your security, verify your email again to finish creating your workspace.</p>
          <div className={s.row}>
            <ButtonLink href="/signup">Start again</ButtonLink>
          </div>
        </div>
      </AuthShell>
    );
  }

  const nameError = errors.firstName ?? errors.lastName;

  return (
    <AuthShell>
      <AuthHeading muted="your account">Set up</AuthHeading>
      <form ref={formRef} className={s.body} onSubmit={onSubmit} noValidate>
        {formError && <Alert title="We couldn’t create your workspace">{formError}</Alert>}
        <div className={s.pair}>
          <TextField label="First name" name="firstName" autoComplete="given-name" value={fields.firstName} onChange={set("firstName")} invalid={!!errors.firstName} errorId="name-error" disabled={pending} />
          <TextField label="Last name" name="lastName" autoComplete="family-name" value={fields.lastName} onChange={set("lastName")} invalid={!!errors.lastName} errorId="name-error" disabled={pending} />
        </div>
        <FieldError id="name-error">{nameError}</FieldError>
        <TextField label="Business name" name="businessName" autoComplete="organization" value={fields.businessName} onChange={set("businessName")} invalid={!!errors.businessName} errorId="business-error" disabled={pending} />
        <FieldError id="business-error">{errors.businessName}</FieldError>
        <TextField
          label="Password"
          name="password"
          autoComplete="new-password"
          revealable
          value={fields.password}
          onChange={set("password")}
          invalid={!!errors.password}
          errorId="password-error"
          aria-describedby="password-strength"
          disabled={pending}
        />
        {fields.password && <PasswordStrength password={fields.password} id="password-strength" />}
        <FieldError id="password-error">{errors.password}</FieldError>
        <div className={s.row}>
          <Button loading={pending} loadingLabel="Creating workspace…">
            Create workspace
          </Button>
          {!pending && (
            <TextLink prefix="Got another account?" href="/login">
              Log in
            </TextLink>
          )}
        </div>
      </form>
    </AuthShell>
  );
}
