"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthHeading, AuthShell, authStyles as s } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button, ButtonLink } from "@/components/ui/Button";
import { api, ApiError, type AuthResult } from "@/lib/api";

/**
 * Authenticated landing page. Placeholder until the designer dashboard is
 * built. Designers who haven't finished or skipped setup are sent there first.
 */
export function Workspace() {
  const router = useRouter();
  const [me, setMe] = useState<AuthResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    api<AuthResult>("/auth/me")
      .then((result) => {
        if (result.business.setup_status === "pending") router.replace("/setup");
        else setMe(result);
      })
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
        <p className={s.lead}>
          You’re signed in as {me.user.email}. The dashboard is coming next.
          {me.business.setup_status === "skipped" && " You skipped setup — you can finish it any time."}
        </p>
        <div className={s.row}>
          {me.business.setup_status === "skipped" && <ButtonLink href="/setup">Finish setup</ButtonLink>}
          <Button type="button" variant="secondary" onClick={logout} loading={signingOut} loadingLabel="Logging out…">
            Log out
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}
