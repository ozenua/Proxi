/**
 * Email transport. Resend sends real email when RESEND_API_KEY is set.
 * Without it, email is printed locally and disabled in production.
 *
 * Subjects must not contain private information.
 */
import { renderMail } from "./email-templates.js";

export type Mail =
  | { kind: "signup_code"; to: string; code: string }
  | { kind: "password_reset"; to: string; url: string }
  | {
      kind: "customer_invitation";
      to: string;
      url: string;
      businessName: string;
      orderReference: string;
      customerName?: string;
      orderTitle?: string;
      /** Personal note from the designer (ORD-08 "Message"). */
      message?: string | null;
      /** Designs waiting for the customer's approval. */
      approvals?: number;
    }
  | {
      /** Tells the designer a customer did something on the portal (BE-13). */
      kind: "designer_notification";
      to: string;
      businessName: string;
      customerName: string;
      orderReference: string;
      /** One line, e.g. "approved Front sketch v2". Kept out of the subject. */
      summary: string;
      url: string;
    }
  | {
      /** Tells the customer something changed on their order (PRD §26). */
      kind: "customer_update";
      to: string;
      businessName: string;
      customerName: string;
      orderReference: string;
      /** One customer-safe line, e.g. "shared a new design for your review". */
      summary: string;
      url: string;
    }
  | {
      /** Confirms a new login email (Settings → My account). Sent to the new address. */
      kind: "email_change";
      to: string;
      url: string;
    }
  | {
      /** Always-on account alert: password or login email changed. */
      kind: "security_alert";
      to: string;
      change: "password_changed" | "email_changed";
      /** For email_changed: the new address, so the owner can spot a takeover. */
      newEmail?: string;
    };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export const consoleMailer: Mailer = {
  async send(mail) {
    // Dev only: prints codes/links so the flow can be exercised locally.
    console.info(`\n[mail:${mail.kind}] to=${mail.to}\n${JSON.stringify(mail, null, 2)}\n`);
  },
};

/**
 * Resend (https://resend.com) over its HTTP API. Uses fetch only, so it runs
 * the same on Node and on Cloudflare Workers. Throws on failure so callers
 * can record it (e.g. invitation status "failed").
 */
export function resendMailer(opts: { apiKey: string; from: string; fetchImpl?: typeof fetch }): Mailer {
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    async send(mail) {
      const { subject, html, text } = renderMail(mail);
      const res = await doFetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: opts.from, to: [mail.to], subject, html, text, tags: [{ name: "kind", value: mail.kind }] }),
      });
      if (!res.ok) {
        // Resend's error body names the problem (e.g. unverified domain); never includes the key.
        const detail = await res.text().catch(() => "");
        throw new Error(`Resend rejected the ${mail.kind} email (${res.status}): ${detail.slice(0, 300)}`);
      }
    },
  };
}

/** Resend in configured deployments; only local development prints email contents. */
export function mailerFromEnv(env: {
  RESEND_API_KEY?: string | null;
  MAIL_FROM?: string;
  NODE_ENV?: string;
  SEND_REAL_EMAIL?: boolean;
}): Mailer {
  // Local development prints email unless real delivery is explicitly requested.
  const deliver = env.NODE_ENV === "production" || env.SEND_REAL_EMAIL === true;
  if (env.RESEND_API_KEY && deliver) {
    const from = env.MAIL_FROM?.trim();
    if (!from) throw new Error("MAIL_FROM is required when RESEND_API_KEY is configured.");
    return resendMailer({ apiKey: env.RESEND_API_KEY, from });
  }
  if (env.NODE_ENV === "production") {
    return {
      async send() {
        throw new Error("RESEND_API_KEY is required to send email in production.");
      },
    };
  }
  return consoleMailer;
}

/** Collects mail in memory; used by tests. */
export function memoryMailer(): Mailer & { outbox: Mail[] } {
  const outbox: Mail[] = [];
  return { outbox, async send(mail) { outbox.push(mail); } };
}
