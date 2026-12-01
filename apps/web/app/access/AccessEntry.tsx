"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthHeading, AuthShell, authStyles as s } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { api, ApiError, NETWORK_ERROR } from "@/lib/api";

/**
 * Customer portal entry (PRD FE-01). The designer's email links to
 * /access#<token>. The fragment never reaches any server, logs or Referer
 * headers; we read it once, strip it from the URL, and exchange it for an
 * HttpOnly, order-scoped session. No order data is rendered here.
 */
type State =
  | { kind: "validating" }
  | { kind: "error"; code: string };

const COPY: Record<string, { title: string; muted?: string; body: string; retry?: boolean }> = {
  INVALID_ACCESS_LINK: {
    title: "This link",
    muted: "isn’t working",
    body: "Make sure you opened the full link from your email. If it still doesn’t work, ask your designer to send it again.",
  },
  ACCESS_REVOKED: {
    title: "This link",
    muted: "is no longer active",
    body: "Your designer has replaced or turned off this link. Check your email for a newer one, or ask them to resend it.",
  },
  ACCESS_EXPIRED: {
    title: "This link",
    muted: "has expired",
    body: "Ask your designer to send you a new link to your order.",
  },
  ORDER_UNAVAILABLE: {
    title: "This order",
    muted: "isn’t available online",
    body: "It may have been archived. Contact your designer if you need details about it.",
  },
  RATE_LIMITED: {
    title: "Too many tries",
    muted: "for now",
    body: "Please wait a minute, then try again.",
    retry: true,
  },
  [NETWORK_ERROR]: {
    title: "You seem",
    muted: "to be offline",
    body: "Check your connection, then try again.",
    retry: true,
  },
  INTERNAL_ERROR: {
    title: "Something",
    muted: "went wrong",
    body: "We couldn’t open your order just now. Please try again in a moment.",
    retry: true,
  },
};

export function AccessEntry() {
  const router = useRouter();
  const tokenRef = useRef<string | null>(null);
  const started = useRef(false);
  const [state, setState] = useState<State>({ kind: "validating" });

  const validate = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return setState({ kind: "error", code: "INVALID_ACCESS_LINK" });
    setState({ kind: "validating" });
    try {
      await api("/customer-access/validate", { body: { token } });
      tokenRef.current = null;
      router.replace("/portal");
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "INTERNAL_ERROR";
      setState({ kind: "error", code: COPY[code] ? code : code === "VALIDATION_ERROR" ? "INVALID_ACCESS_LINK" : "INTERNAL_ERROR" });
    }
  }, [router]);

  useEffect(() => {
    if (started.current) return; // StrictMode double-invoke guard
    started.current = true;
    tokenRef.current = window.location.hash.slice(1) || null;
    window.history.replaceState(null, "", window.location.pathname);
    void validate();
  }, [validate]);

  if (state.kind === "validating") {
    return (
      <AuthShell>
        <div aria-busy="true" aria-live="polite">
          <AuthHeading muted="your order…">Opening</AuthHeading>
        </div>
      </AuthShell>
    );
  }

  const copy = COPY[state.code];
  return (
    <AuthShell>
      <AuthHeading muted={copy.muted}>{copy.title}</AuthHeading>
      <div className={s.body}>
        <p className={s.lead} role="alert">
          {copy.body}
        </p>
        {copy.retry && tokenRef.current && (
          <div className={s.row}>
            <Button type="button" onClick={() => void validate()}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </AuthShell>
  );
}
