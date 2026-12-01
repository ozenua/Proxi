"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthHeading, AuthShell, FieldError, authStyles as s } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button, ButtonLink } from "@/components/ui/Button";
import { PasswordStrength } from "@/components/ui/PasswordStrength";
import { TextField } from "@/components/ui/TextField";
import { api, ApiError } from "@/lib/api";
import { isStrongPassword } from "@/lib/password-rules";

type Status = "checking" | "ready" | "invalid" | "done";

export function ResetPassword() {
  const tokenRef = useRef<string | null>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // The token arrives in the URL fragment. Read it once, then strip it from
    // the address bar and history so it can't leak via screenshots or sharing.
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) return setStatus("invalid");
    tokenRef.current = token;
    api("/auth/password/reset/check", { body: { token } })
      .then(() => setStatus("ready"))
      .catch(() => setStatus("invalid"));
  }, []);

  const matches = confirm.length > 0 && confirm === password;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: typeof errors = {};
    if (!isStrongPassword(password)) errs.password = "Use 8+ characters with a number, upper & lower case and a symbol.";
    else if (!matches) errs.confirm = "Passwords don’t match.";
    setErrors(errs);
    if (errs.password) return newRef.current?.focus();
    if (errs.confirm) return confirmRef.current?.focus();

    setPending(true);
    try {
      await api("/auth/password/reset", { body: { token: tokenRef.current, password } });
      setStatus("done");
    } catch (err) {
      setPending(false);
      if (err instanceof ApiError && err.code === "RESET_TOKEN_INVALID") setStatus("invalid");
      else if (err instanceof ApiError && err.code === "VALIDATION_ERROR") setErrors({ password: err.fields.password });
      else setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }

  if (status === "checking") return null;

  if (status === "invalid") {
    return (
      <AuthShell>
        <AuthHeading muted="has expired">This reset link</AuthHeading>
        <div className={s.body}>
          <p className={s.lead}>Reset links work once and expire after 30 minutes. Request a new one to continue.</p>
          <div className={s.row}>
            <ButtonLink href="/forgot-password">Request a new link</ButtonLink>
            <ButtonLink href="/login" variant="ghost">
              Back to log in
            </ButtonLink>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (status === "done") {
    return (
      <AuthShell>
        <div className={s.badge} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/tick-circle-lg.svg" alt="" width={32} height={32} />
        </div>
        <AuthHeading muted="You’re all set">Password updated.</AuthHeading>
        <div className={s.body}>
          <p className={s.lead}>Use your new password next time you log in. Other devices have been signed out.</p>
          <div className={s.row}>
            <ButtonLink href="/workspace">Continue to Proxi</ButtonLink>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthHeading muted="a new password">Create</AuthHeading>
      <form className={s.body} onSubmit={onSubmit} noValidate>
        {formError && <Alert title="We couldn’t update your password">{formError}</Alert>}
        <TextField
          ref={newRef}
          label="New password"
          name="new-password"
          autoComplete="new-password"
          revealable
          autoFocus
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setErrors({});
          }}
          invalid={!!errors.password}
          errorId="new-password-error"
          aria-describedby="new-password-strength"
        />
        {password && <PasswordStrength password={password} id="new-password-strength" />}
        <FieldError id="new-password-error">{errors.password}</FieldError>
        <TextField
          ref={confirmRef}
          label="Confirm password"
          name="confirm-password"
          autoComplete="new-password"
          revealable
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setErrors((x) => ({ ...x, confirm: undefined }));
          }}
          invalid={!!errors.confirm}
          errorId="confirm-error"
        />
        {errors.confirm ? (
          <FieldError id="confirm-error">{errors.confirm}</FieldError>
        ) : (
          matches && <p className={s.success} role="status">Passwords match.</p>
        )}
        <div className={s.row}>
          <Button loading={pending} loadingLabel="Updating…">
            Update password
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
