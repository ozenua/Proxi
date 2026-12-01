"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthHeading, AuthShell, FieldError, TextLink, authStyles as s } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { CodeInput } from "@/components/ui/CodeInput";
import { api, ApiError } from "@/lib/api";
import { signupStore, type SignupState } from "@/lib/signup-store";
import { formatCountdown, useCountdown } from "@/lib/use-countdown";

const LENGTH = 6;

export function VerifyEmail() {
  const router = useRouter();
  const [state, setState] = useState<SignupState | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const resendIn = useCountdown(state?.resend_available_at ?? null);

  useEffect(() => {
    const saved = signupStore.get();
    if (!saved) router.replace("/signup");
    else setState(saved);
  }, [router]);

  async function verify(value = code) {
    if (!state || value.length !== LENGTH || pending) return;
    setPending(true);
    setError(null);
    try {
      await api("/auth/signup/verify", { body: { email: state.email, code: value } });
      router.push("/signup/details");
    } catch (err) {
      setPending(false);
      if (!(err instanceof ApiError)) return setError("Something went wrong. Please try again.");
      if (err.code === "INVALID_CODE") {
        const left = Number(err.details.attempts_left);
        setError(`That code isn’t right. Check the email and try again — ${left} ${left === 1 ? "attempt" : "attempts"} left.`);
      } else if (err.code === "TOO_MANY_ATTEMPTS" || err.code === "CODE_EXPIRED") {
        setBlocked(true);
        setError(`${err.message}`);
      } else {
        setError(err.message);
      }
    }
  }

  async function resend() {
    if (!state || resending) return;
    setResending(true);
    try {
      const data = await api<SignupState>("/auth/signup/start", { body: { email: state.email } });
      signupStore.set(data);
      setState(data);
      setCode("");
      setError(null);
      setBlocked(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t resend the code. Please try again.");
    } finally {
      setResending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void verify();
  }

  if (!state) return null;
  const minutes = Math.max(1, Math.round((new Date(state.expires_at).getTime() - Date.now()) / 60000));

  return (
    <AuthShell>
      <AuthHeading muted="for a code">Check your email</AuthHeading>
      <form className={s.body} onSubmit={onSubmit} noValidate>
        <p className={s.lead}>
          We sent a {LENGTH}-digit code to {state.email}. It expires in {minutes} minutes.
        </p>
        <CodeInput
          length={LENGTH}
          value={code}
          onChange={(v) => {
            setCode(v);
            if (error && !blocked) setError(null);
          }}
          onComplete={(v) => void verify(v)}
          invalid={!!error}
          disabled={blocked}
          autoFocus
          describedBy={error ? "code-error" : undefined}
        />
        <FieldError id="code-error">{error}</FieldError>
        <div className={s.row}>
          <Button disabled={code.length !== LENGTH || blocked} loading={pending} loadingLabel="Verifying…">
            Verify email
          </Button>
          {resendIn > 0 ? (
            <p className={`${s.caption} ${s.captionSubtle}`} aria-live="off">
              Resend code in {formatCountdown(resendIn)}
            </p>
          ) : (
            <TextLink prefix="Didn’t get it?" onClick={resend}>
              {resending ? "Sending…" : "Resend code"}
            </TextLink>
          )}
        </div>
        <TextLink prefix="Wrong email?" href="/signup">
          Change it
        </TextLink>
      </form>
    </AuthShell>
  );
}
