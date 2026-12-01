/** Lifetimes and limits for authentication flows. Kept in one place so the
 * values shown in the UI copy ("expires in 10 minutes") stay in sync. */
export const AUTH = {
  /** Sign-up email verification code. */
  CODE_LENGTH: 6,
  CODE_TTL_MS: 10 * 60 * 1000,
  CODE_MAX_ATTEMPTS: 5,
  CODE_RESEND_COOLDOWN_MS: 45 * 1000,
  /** Window to finish account details after the code is verified. */
  SIGNUP_TICKET_TTL_MS: 30 * 60 * 1000,

  /** Designer session. */
  SESSION_TTL_MS: 14 * 24 * 60 * 60 * 1000,

  /** Login lockout: after N failures, pause sign-in for the duration. */
  LOGIN_MAX_FAILURES: 5,
  LOGIN_LOCK_MS: 15 * 60 * 1000,

  PASSWORD_RESET_TTL_MS: 30 * 60 * 1000,
  PASSWORD_RESET_RESEND_COOLDOWN_MS: 59 * 1000,

  /** Customer portal session exchanged from an access link. */
  PORTAL_SESSION_TTL_MS: 2 * 60 * 60 * 1000,
} as const;

export const COOKIES = {
  SESSION: "proxi_session",
  SIGNUP_TICKET: "proxi_signup",
  PORTAL: "proxi_portal",
} as const;

export const ORDER_STATUS = ["draft", "active", "completed", "archived", "restricted"] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];
