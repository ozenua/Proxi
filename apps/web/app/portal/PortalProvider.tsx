"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AuthHeading, AuthShell, authStyles } from "@/components/auth/AuthShell";
import { api, ApiError } from "@/lib/api";
import { SESSION_ENDED, type PortalOverview } from "@/lib/portal";

type Ctx = {
  overview: PortalOverview;
  /** Re-fetch after a mutation so badges, status and pending actions update. */
  refresh: () => Promise<void>;
  /** Call when any portal request fails; ends the portal on session errors. */
  handleError: (err: unknown) => string;
  /** A designer's read-only preview: the server refuses every action. */
  preview: boolean;
};

const PortalContext = createContext<Ctx | null>(null);

export function usePortal() {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error("usePortal must be used inside the portal");
  return ctx;
}

/** Loads the customer's order summary once for every portal page (BE-02). */
export function PortalProvider({ children }: { children: ReactNode }) {
  const [overview, setOverview] = useState<PortalOverview | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);

  const handleError = useCallback((err: unknown) => {
    if (err instanceof ApiError && SESSION_ENDED[err.code]) {
      setEnded(SESSION_ENDED[err.code]);
      return SESSION_ENDED[err.code];
    }
    return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
  }, []);

  const refresh = useCallback(async () => {
    try {
      setOverview(await api<PortalOverview>("/customer-portal"));
    } catch (err) {
      const msg = handleError(err);
      if (!(err instanceof ApiError && SESSION_ENDED[err.code])) setEnded(msg);
    }
  }, [handleError]);

  // Keep badges (new messages, designs to approve) current while the portal is open.
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), 30000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    void refresh();
    api<{ session: { preview?: boolean } }>("/customer-portal/session")
      .then((s) => setPreview(Boolean(s.session.preview)))
      .catch(() => undefined);
  }, [refresh]);

  if (ended) {
    return (
      <AuthShell>
        <AuthHeading muted="your order">Open</AuthHeading>
        <p className={authStyles.lead} role="status">
          {ended}
        </p>
      </AuthShell>
    );
  }
  if (!overview) return null;
  return <PortalContext.Provider value={{ overview, refresh, handleError, preview }}>{children}</PortalContext.Provider>;
}
