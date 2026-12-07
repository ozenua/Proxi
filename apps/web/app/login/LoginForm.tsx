"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AuthHeading, AuthShell, FieldError, TextLink, authStyles as s } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError, type AuthResult } from "@/lib/api";

type Problem =
  | { kind: "credentials"; maxAttempts: number; lockMinutes: number }
  | { kind: "locked"; minutes: number }
  | { kind: "other"; message: string };

export function LoginForm() {
  const router = useRouter();
  const toast = useToast();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    const errs: typeof fieldErrors = {};
    if (!email.trim()) errs.email = "Enter your email address.";
    if (!password) errs.password = "Enter your password.";
    setFieldErrors(errs);
    if (errs.email) return emailRef.current?.focus();
    if (errs.password) return passwordRef.current?.focus();

    setPending(true);
    try {
      const out = await api<AuthResult & { reactivated?: boolean }>("/auth/login", { body: { email, password } });
      if (out.reactivated) toast("Welcome back. Your workspace and customer links are active again.");
      // Settings → Workspace preferences → Default landing page.
      router.replace(`/${out.business.landing_page ?? "overview"}`);
    } catch (err) {
      setPending(false);
      if (!(err instanceof ApiError)) return setProblem({ kind: "other", message: "Something went wrong. Please try again." });
      if (err.code === "INVALID_CREDENTIALS") {
        setProblem({ kind: "credentials", maxAttempts: Number(err.details.max_attempts ?? 5), lockMinutes: Number(err.details.lock_minutes ?? 15) });
        setPassword("");
        passwordRef.current?.focus();
      } else if (err.code === "ACCOUNT_LOCKED") {
        setProblem({ kind: "locked", minutes: Math.ceil(Number(err.details.retry_after_seconds ?? 900) / 60) });
      } else if (err.code === "VALIDATION_ERROR") {
        setFieldErrors(err.fields);
      } else {
        setProblem({ kind: "other", message: err.message });
      }
    }
  }

  const passwordInvalid = problem?.kind === "credentials" || !!fieldErrors.password;

  return (
    <AuthShell>
      <AuthHeading muted="to Proxi">Welcome back</AuthHeading>
      <form className={s.body} onSubmit={onSubmit} noValidate>
        {problem?.kind === "credentials" && (
          <Alert title="Email or password is incorrect">
            Check your details and try again. After {problem.maxAttempts} attempts we’ll pause sign-in for {problem.lockMinutes} minutes.
          </Alert>
        )}
        {problem?.kind === "locked" && (
          <Alert title="Sign-in is paused">
            Too many incorrect attempts. Try again in about {problem.minutes} {problem.minutes === 1 ? "minute" : "minutes"}, or reset your password.
          </Alert>
        )}
        {problem?.kind === "other" && <Alert title="We couldn’t log you in">{problem.message}</Alert>}

        <TextField
          ref={emailRef}
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          invalid={!!fieldErrors.email}
          errorId="login-email-error"
        />
        <FieldError id="login-email-error">{fieldErrors.email}</FieldError>
        <TextField
          ref={passwordRef}
          label="Password"
          name="password"
          autoComplete="current-password"
          revealable
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          invalid={passwordInvalid}
          errorId="login-password-error"
        />
        <FieldError id="login-password-error">{fieldErrors.password}</FieldError>
        <div className={s.row}>
          <Button loading={pending} loadingLabel="Logging in…">
            Log in
          </Button>
          <TextLink href="/forgot-password">Forgot password?</TextLink>
        </div>
        {!problem && (
          <TextLink prefix="New to Proxi?" href="/signup">
            Create an account
          </TextLink>
        )}
      </form>
    </AuthShell>
  );
}
