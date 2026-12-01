/**
 * Email transport. The PRD leaves the provider open (§40.6), so this is an
 * interface with a development implementation that logs to the console.
 * Swap `consoleMailer` for a provider-backed implementation (queued, with
 * retry/backoff per BE-13) without touching callers.
 *
 * Subjects must not contain private information.
 */
export type Mail =
  | { kind: "signup_code"; to: string; code: string }
  | { kind: "password_reset"; to: string; url: string }
  | { kind: "customer_invitation"; to: string; url: string; businessName: string; orderReference: string };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export const consoleMailer: Mailer = {
  async send(mail) {
    // Dev only: prints codes/links so the flow can be exercised locally.
    console.info(`\n[mail:${mail.kind}] to=${mail.to}\n${JSON.stringify(mail, null, 2)}\n`);
  },
};

/** Collects mail in memory; used by tests. */
export function memoryMailer(): Mailer & { outbox: Mail[] } {
  const outbox: Mail[] = [];
  return { outbox, async send(mail) { outbox.push(mail); } };
}
