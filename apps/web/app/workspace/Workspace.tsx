"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthHeading, AuthShell, authStyles as s } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api, ApiError, type AuthResult } from "@/lib/api";

/**
 * Authenticated landing page. Placeholder until the onboarding
 * ("Complete setup") and designer dashboard screens are built.
 */
export function Workspace() {
  const router = useRouter();
  const [me, setMe] = useState<AuthResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    api<AuthResult>("/auth/me")
      .then(setMe)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
  }, [router]);

  async function logout() {
    setSigningOut(true);
    await api("/auth/logout", { body: {} }).catch(() => undefined);
    router.replace("/login");
  }

  if (error) {
    return (
      <AuthShell>
        <Alert title="We couldn’t load your workspace">{error}</Alert>
      </AuthShell>
    );
  }
  if (!me) return null;

  return (
    <AuthShell>
      <AuthHeading muted={me.business.name}>Hi {me.user.first_name},</AuthHeading>
      <div className={s.body}>
        <p className={s.lead}>You’re signed in as {me.user.email}. Workspace setup comes next.</p>
        <div className={s.row}>
          <Button type="button" variant="secondary" onClick={logout} loading={signingOut} loadingLabel="Logging out…">
            Log out
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}
