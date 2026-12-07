export const ERROR_CODES = {
  // Shared (PRD §33)
  VALIDATION_ERROR: 400,
  PERMISSION_DENIED: 403,
  RESOURCE_NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_FILE_TYPE: 415,
  INTERNAL_ERROR: 500,
  DATABASE_UNAVAILABLE: 503,
  // Designer auth
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  ACCOUNT_LOCKED: 423,
  EMAIL_TAKEN: 409,
  INVALID_CODE: 400,
  CODE_EXPIRED: 410,
  TOO_MANY_ATTEMPTS: 429,
  RESEND_TOO_SOON: 429,
  SIGNUP_TICKET_INVALID: 401,
  RESET_TOKEN_INVALID: 400,
  EMAIL_CHANGE_INVALID: 400,
  NOT_IMPLEMENTED: 501,
  // Customers & orders
  CUSTOMER_EXISTS: 409,
  OVERPAYMENT_UNCONFIRMED: 409,
  // Customer access (PRD §33)
  INVALID_ACCESS_LINK: 401,
  ACCESS_REVOKED: 401,
  ACCESS_EXPIRED: 401,
  ORDER_UNAVAILABLE: 403,
  SESSION_EXPIRED: 401,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = ERROR_CODES[code];
  }
}
