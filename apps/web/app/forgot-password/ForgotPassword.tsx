"use client";
import { useRef, useState, type FormEvent } from "react";
import { AuthHeading, AuthShell, FieldError, TextLink, authStyles as s } from "@/components/auth/AuthShell";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { api, ApiError } from "@/lib/api";
import { formatCountdown, useCountdown } from "@/lib/use-countdown";

type Sent = { email: string; resend_available_at: string; expires_in_minutes: number };

export function ForgotPassword() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const resendIn = useCountdown(sent?.resend_available_at ?? null);

  async function request(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      setSent(await api<Sent>("/auth/password/forgot", { body: { email } }));
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.email ?? err.message) : "Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <AuthShell>
        <AuthHeading muted="your inbox">Check</AuthHeading>
        <div className={s.body}>
          <p className={s.lead} role="status">
            If an account exists for {sent.email}, you’ll get a reset link in a few minutes. The link expires in {sent.expires_in_minutes} minutes.
          </p>
          <div className={s.row}>
            <ButtonLink href="/login" variant="secondary">
              Back to log in
            </ButtonLink>
            {resendIn > 0 ? (
              <p className={`${s.caption} ${s.captionSubtle}`}>Resend link in {formatCountdown(resendIn)}</p>
            ) : (
              <TextLink prefix="Didn’t get it?" onClick={() => void request()}>
                {pending ? "Sending…" : "Resend link"}
              </TextLink>
            )}
          </div>
          <FieldError id="resend-error">{error}</FieldError>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthHeading muted="your password">Reset</AuthHeading>
      <form className={s.body} onSubmit={request} noValidate>
        <p className={s.lead}>Enter the email you signed up with and we’ll send you a reset link.</p>
        <TextField
          ref={inputRef}
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          invalid={!!error}
          errorId="forgot-email-error"
        />
        <FieldError id="forgot-email-error">{error}</FieldError>
        <div className={s.row}>
          <Button loading={pending} loadingLabel="Sending…">
            Send reset link
          </Button>
          <TextLink prefix="Remembered it?" href="/login">
            Log in
          </TextLink>
        </div>
      </form>
    </AuthShell>
  );
}
