"use client";
import { useEffect, useState } from "react";
import { AuthHeading, AuthShell, authStyles as s } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";

type PortalSession = {
  order: { reference: string; title: string | null; status: string };
  customer: { first_name: string };
  business: { name: string };
  session: { expires_at: string };
};

const ENDED: Record<string, string> = {
  SESSION_EXPIRED: "Your session has ended. Open the link from your designer’s email to continue.",
  ACCESS_REVOKED: "This order link is no longer active. Check your email for a newer one.",
  ACCESS_EXPIRED: "This order link has expired. Ask your designer to send a new one.",
  ORDER_UNAVAILABLE: "This order isn’t available online any more. Contact your designer for details.",
};

/**
 * Authenticated customer portal shell. Confirms the order-scoped session;
 * the portal sections (FE-02 onward) are out of scope for this slice.
 */
export function PortalHome() {
  const [data, setData] = useState<PortalSession | null>(null);
  const [ended, setEnded] = useState<string | null>(null);

  useEffect(() => {
    api<PortalSession>("/customer-portal/session")
      .then(setData)
      .catch((err) => setEnded(err instanceof ApiError ? (ENDED[err.code] ?? err.message) : "Something went wrong."));
  }, []);

  async function leave() {
    await api("/customer-portal/session/end", { body: {} }).catch(() => undefined);
    setData(null);
    setEnded("You’ve left your order. Use the link in your email to come back any time.");
  }

  if (ended) {
    return (
      <AuthShell>
        <AuthHeading muted="your order">Open</AuthHeading>
        <p className={s.lead} role="status">{ended}</p>
      </AuthShell>
    );
  }
  if (!data) return null;

  return (
    <AuthShell>
      <p className={s.caption}>
        {data.business.name} · Order {data.order.reference}
      </p>
      <AuthHeading muted={data.order.title ?? "welcome to your order"}>Hi {data.customer.first_name},</AuthHeading>
      <div className={s.body}>
        <p className={s.lead}>You’re viewing order {data.order.reference}. Updates from {data.business.name} will appear here.</p>
        <div className={s.row}>
          <Button type="button" variant="secondary" onClick={leave}>
            Leave
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}
