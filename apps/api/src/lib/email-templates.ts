import type { Mail } from "./mailer.js";

/**
 * Subject, HTML and plain-text bodies for each email Proxi sends.
 * Subjects never contain private details (PRD: subjects may be shown on
 * lock screens). Every value interpolated into HTML is escaped.
 */
export type RenderedMail = { subject: string; html: string; text: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(title: string, body: string, cta?: { label: string; url: string }) {
  const button = cta
    ? `<p style="margin:28px 0"><a href="${esc(cta.url)}" style="display:inline-block;padding:14px 28px;border-radius:32px;background:#000;color:#fff;font-weight:600;text-decoration:none">${esc(cta.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#fafafa;font-family:Inter,Arial,sans-serif;color:#111">
<div style="max-width:520px;margin:0 auto;padding:32px;background:#fff;border:1px solid #ededed;border-radius:24px">
<p style="margin:0 0 24px;font-family:Georgia,serif;font-style:italic;font-size:26px">Proxi</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.25">${esc(title)}</h1>
${body}${button}
<p style="margin:24px 0 0;font-size:12px;color:#999">You’re receiving this because of activity on Proxi. If this wasn’t you, you can ignore it.</p>
</div></body></html>`;
}

const p = (text: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#444">${esc(text)}</p>`;

export function renderMail(mail: Mail): RenderedMail {
  switch (mail.kind) {
    case "signup_code":
      return {
        subject: "Your Proxi verification code",
        text: `Your Proxi verification code is ${mail.code}. It expires in 10 minutes.`,
        html: layout(
          "Verify your email",
          `${p("Enter this code to finish creating your Proxi workspace. It expires in 10 minutes.")}<p style="margin:16px 0;font-size:32px;font-weight:700;letter-spacing:6px">${esc(mail.code)}</p>`,
        ),
      };
    case "password_reset":
      return {
        subject: "Reset your Proxi password",
        text: `Reset your Proxi password: ${mail.url}\nThis link expires in 30 minutes. If you didn't ask for it, ignore this email.`,
        html: layout("Reset your password", p("Use the button below to choose a new password. The link expires in 30 minutes."), { label: "Reset password", url: mail.url }),
      };
    case "customer_invitation": {
      const greeting = mail.customerName ? `Hi ${mail.customerName},` : "Hi,";
      const order = mail.orderTitle ?? mail.orderReference;
      const intro = mail.message?.trim() || `${mail.businessName} has set up your order “${order}” on Proxi. Follow its progress, see designs and message the studio — no account needed.`;
      const approvals = mail.approvals ? `${mail.approvals} design${mail.approvals === 1 ? " is" : "s are"} waiting for your approval.` : "";
      return {
        // The business name is fine in a subject; the order details are not.
        subject: `${mail.businessName} shared your order with you`,
        text: `${greeting}\n\n${intro}\n${approvals ? `\n${approvals}\n` : ""}\nOpen your order: ${mail.url}\n\nReference: ${mail.orderReference}`,
        html: layout(`Your order from ${mail.businessName}`, `${p(greeting)}${p(intro)}${approvals ? p(approvals) : ""}${p(`Reference: ${mail.orderReference}`)}`, { label: "View your order", url: mail.url }),
      };
    }
    case "customer_update":
      return {
        subject: `Update on your order from ${mail.businessName}`,
        text: `Hi ${mail.customerName},\n\n${mail.businessName} ${mail.summary}.\n\nOpen your order: ${mail.url}\nIf the page asks for your link, use the one from your invitation email.\n\nReference: ${mail.orderReference}`,
        html: layout(`${mail.businessName} ${mail.summary}`, `${p(`Hi ${mail.customerName},`)}${p("If the page asks for your link, use the one from your invitation email.")}${p(`Reference: ${mail.orderReference}`)}`, { label: "View your order", url: mail.url }),
      };
    case "designer_notification":
      return {
        subject: `New activity on ${mail.orderReference}`,
        text: `${mail.customerName} ${mail.summary} on ${mail.orderReference}.\n\nOpen Proxi: ${mail.url}`,
        html: layout(`${mail.customerName} ${mail.summary}`, p(`Order ${mail.orderReference} · ${mail.businessName}`), { label: "Open in Proxi", url: mail.url }),
      };
    case "email_change":
      return {
        subject: "Confirm your new Proxi email",
        text: `Confirm this address as your Proxi login email: ${mail.url}\nThe link expires in 24 hours. Until you confirm, you keep signing in with your current email.`,
        html: layout("Confirm your new email", p("Use the button below to make this your Proxi login email. The link expires in 24 hours. Until you confirm, you keep signing in with your current email."), { label: "Confirm email", url: mail.url }),
      };
    case "security_alert": {
      const what = mail.change === "password_changed" ? "Your Proxi password was changed" : "Your Proxi login email was changed";
      const detail =
        mail.change === "password_changed"
          ? "Other devices were signed out. If you didn’t do this, reset your password straight away from the Proxi sign-in page."
          : `Your login email is now ${mail.newEmail ?? "a new address"}. If you didn’t do this, contact Proxi support straight away.`;
      return { subject: what, text: `${what}.\n\n${detail}`, html: layout(what, p(detail)) };
    }
  }
}
