"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AuthHeading, AuthShell, FieldError, TextLink, authStyles as s } from "@/components/auth/AuthShell";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { api, ApiError } from "@/lib/api";
import { signupStore, type SignupState } from "@/lib/signup-store";
import styles from "./SignupStart.module.css";

export function SignupStart() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState(() => signupStore.get()?.email ?? "");
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const data = await api<SignupState>("/auth/signup/start", { body: { email } });
      signupStore.set(data);
      router.push("/signup/verify");
    } catch (err) {
      if (err instanceof ApiError && err.code === "EMAIL_TAKEN") {
        setTaken(true);
      } else {
        setError(err instanceof ApiError ? (err.fields.email ?? err.message) : "Something went wrong. Please try again.");
      }
      setPending(false);
    }
  }

  async function onGoogle() {
    try {
      await api("/auth/google");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Google sign-in isn’t available right now.");
    }
  }

  if (taken) {
    return (
      <AuthShell>
        <AuthHeading muted="your customer management platform">Welcome to Proxi,</AuthHeading>
        <div className={s.body}>
          <TextField label="Email address" type="email" value={email} readOnly invalid errorId="email-error" />
          <FieldError id="email-error">This email already has a Proxi account.</FieldError>
          <div className={s.row}>
            <ButtonLink href="/login">Log in instead</ButtonLink>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setTaken(false);
                setEmail("");
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            >
              Use a different email
            </Button>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthHeading muted="your customer management platform">Welcome to Proxi,</AuthHeading>
      <form className={s.body} onSubmit={onSubmit} noValidate>
        <button type="button" className={styles.google} onClick={onGoogle}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/google.svg" alt="" width={24} height={24} />
          Continue with Google
        </button>
        {notice && <p className={s.caption} role="status">{notice}</p>}

        <div className={s.divider}>
          <span>Or continue with email</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/divider-line.svg" alt="" width={386} height={1} className={s.dividerLine} />
        </div>

        <div className={styles.emailRow}>
          <TextField
            ref={inputRef}
            label="Your email address"
            type="email"
            name="email"
            autoComplete="email"
            leadingIcon="/icons/sms.svg"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            invalid={!!error}
            errorId="email-error"
            required
          />
          <Button loading={pending}>Continue</Button>
        </div>
        <FieldError id="email-error">{error}</FieldError>
        <TextLink prefix="Already have an account?" href="/login">
          Log in
        </TextLink>
      </form>
    </AuthShell>
  );
}
