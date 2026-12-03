import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/env.js";
import { renderMail } from "../src/lib/email-templates.js";
import { mailerFromEnv, consoleMailer, resendMailer } from "../src/lib/mailer.js";

describe("Resend mailer", () => {
  it("posts a rendered email to Resend with the API key", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: "email_123" }), { status: 200 });
    }) as unknown as typeof fetch;
    const mailer = resendMailer({ apiKey: "re_test", from: "Proxi <hello@proxi.app>", fetchImpl: fakeFetch });
    await mailer.send({ kind: "password_reset", to: "oz@example.com", url: "https://app.proxi.test/reset-password#token=abc" });

    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    const body = JSON.parse(calls[0].init.body as string);
    expect(body).toMatchObject({ from: "Proxi <hello@proxi.app>", to: ["oz@example.com"], subject: "Reset your Proxi password" });
    expect(body.html).toContain("https://app.proxi.test/reset-password#token=abc");
  });

  it("throws when Resend rejects the email, so callers can record the failure", async () => {
    const fakeFetch = (async () => new Response('{"message":"domain not verified"}', { status: 403 })) as unknown as typeof fetch;
    const mailer = resendMailer({ apiKey: "re_test", from: "x@y.z", fetchImpl: fakeFetch });
    await expect(mailer.send({ kind: "signup_code", to: "a@b.co", code: "123456" })).rejects.toThrow(/403/);
  });

  it("falls back to the console when no key is configured", () => {
    expect(mailerFromEnv({ RESEND_API_KEY: null, MAIL_FROM: "x" })).toBe(consoleMailer);
  });

  it("does not print email contents to logs in production when Resend is unconfigured", async () => {
    const mailer = mailerFromEnv({ RESEND_API_KEY: null, NODE_ENV: "production" });
    await expect(mailer.send({ kind: "signup_code", to: "a@b.co", code: "123456" })).rejects.toThrow(
      "RESEND_API_KEY is required to send email in production.",
    );
  });

  it("allows production startup without a Resend key or sender", () => {
    const env = loadEnv({
      DATABASE_URL: "postgresql://test",
      WEB_ORIGIN: "https://proxi-test.example.workers.dev",
      COOKIE_SECURE: "true",
      NODE_ENV: "production",
    });

    expect(env.MAIL_FROM).toBeUndefined();
    expect(() => mailerFromEnv(env)).not.toThrow();
  });

  it("requires a sender when Resend is configured", () => {
    expect(() =>
      loadEnv({
        DATABASE_URL: "postgresql://test",
        RESEND_API_KEY: "re_test",
      }),
    ).toThrow("MAIL_FROM is required when RESEND_API_KEY is configured.");
  });

  it("escapes customer-supplied text in HTML and keeps details out of the subject", () => {
    const mail = renderMail({ kind: "customer_invitation", to: "a@b.co", url: "https://x/access#t", businessName: "Oz <Studio>", orderReference: "ORD-0001", orderTitle: "Wedding", message: "<script>alert(1)</script>" });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.subject).not.toContain("Wedding");
  });
});
