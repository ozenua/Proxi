"use client";
import { useEffect, useState } from "react";
import { AuthHeading, AuthShell, authStyles as s } from "@/components/auth/AuthShell";
import { ButtonLink } from "@/components/ui/Button";
import { api } from "@/lib/api";

type Status = "checking" | "done" | "invalid";

/** Landing page for the "confirm your new email" link (dev notes §7 My account). */
export function VerifyEmail() {
  const [status, setStatus] = useState<Status>("checking");
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    // Token arrives in the fragment; strip it from the address bar straight away.
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) return setStatus("invalid");
    api<{ email: string }>("/auth/email/confirm", { body: { token } })
      .then((d) => (setEmail(d.email), setStatus("done")))
      .catch(() => setStatus("invalid"));
  }, []);

  if (status === "checking") return null;

  if (status === "invalid") {
    return (
      <AuthShell>
        <AuthHeading muted="has expired">This confirmation link</AuthHeading>
        <div className={s.body}>
          <p className={s.lead}>Confirmation links work once and expire after 24 hours. Change your email again from Settings to get a new one.</p>
          <div className={s.row}>
            <ButtonLink href="/settings/account">Go to Settings</ButtonLink>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthHeading muted="confirmed">Email</AuthHeading>
      <div className={s.body}>
        <p className={s.lead}>{email ? `You now sign in with ${email}.` : "Your new email is confirmed."} We’ve let your old address know.</p>
        <div className={s.row}>
          <ButtonLink href="/settings/account">Back to Settings</ButtonLink>
        </div>
      </div>
    </AuthShell>
  );
}
