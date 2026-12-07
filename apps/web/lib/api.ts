/**
 * Centralised API client (PRD FE-13). All requests go to the same origin;
 * Next.js proxies /api/* to the backend so HttpOnly cookies are first-party.
 */
export type ApiErrorBody = { code: string; message: string; details: Record<string, unknown> };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** Field-level messages from a VALIDATION_ERROR response. */
  get fields(): Record<string, string> {
    return (this.details.fields as Record<string, string> | undefined) ?? {};
  }
}

export const NETWORK_ERROR = "NETWORK_ERROR";

type Init = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON body. */
  body?: unknown;
  /** Raw body (e.g. an image upload); sent with its own Content-Type. */
  raw?: Blob;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

export async function api<T>(path: string, init: Init = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? (init.body === undefined && init.raw === undefined ? "GET" : "POST"),
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.raw ? { "Content-Type": init.raw.type } : {}),
        ...init.headers,
      },
      body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      signal: init.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, NETWORK_ERROR, "We couldn’t reach Proxi. Check your connection and try again.");
  }

  const json = (await res.json().catch(() => null)) as { data?: T; error?: ApiErrorBody } | null;
  if (!res.ok || !json || json.error) {
    const e = json?.error;
    throw new ApiError(
      res.status,
      e?.code ?? "INTERNAL_ERROR",
      e?.message ?? "Something went wrong on our side. Please try again.",
      e?.details ?? {},
    );
  }
  return json.data as T;
}

export type User = { id: string; email: string; first_name: string; last_name: string; photo_url?: string | null };
export type SetupStatus = "pending" | "completed" | "skipped";
export type LandingPage = "overview" | "orders" | "activity";
export type Business = { id: string; name: string; setup_status: SetupStatus; landing_page?: LandingPage; time_format?: "12h" | "24h"; date_format?: string; currency?: string };
export type AuthResult = { user: User; business: Business };
