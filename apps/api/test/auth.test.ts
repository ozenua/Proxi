import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

const EMAIL = "oz@ozstudio.co";
const PASSWORD = "Str0ng-pass!";

let ctx: Awaited<ReturnType<typeof makeApp>>;

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

function post(url: string, payload: unknown, cookies?: ReturnType<typeof jar>) {
  return ctx.app.inject({
    method: "POST",
    url: `/api/v1/auth${url}`,
    payload: payload as object,
    headers: { origin: ORIGIN, ...(cookies ? { cookie: cookies.header() } : {}) },
  });
}

async function signUp(cookies = jar()) {
  await post("/signup/start", { email: EMAIL });
  const mail = ctx.mailer.outbox.at(-1);
  if (mail?.kind !== "signup_code") throw new Error("no code");
  const verify = await post("/signup/verify", { email: EMAIL, code: mail.code }, cookies);
  cookies.store(verify);
  const done = await post(
    "/signup/complete",
    { firstName: "Ozenua", lastName: "Oluwatobi", businessName: "Oz Studio", password: PASSWORD },
    cookies,
  );
  cookies.store(done);
  return { cookies, done };
}

describe("sign up", () => {
  it("creates a user and workspace after email verification, and signs in", async () => {
    const { cookies, done } = await signUp();
    expect(done.statusCode).toBe(200);
    expect(done.json().data.business.name).toBe("Oz Studio");

    const me = await ctx.app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: cookies.header() } });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.user.email).toBe(EMAIL);
  });

  it("rejects an email that already has an account", async () => {
    await signUp();
    const res = await post("/signup/start", { email: EMAIL.toUpperCase() });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("EMAIL_TAKEN");
  });

  it("counts down attempts on a wrong code and then blocks", async () => {
    await post("/signup/start", { email: EMAIL });
    const { code } = ctx.mailer.outbox[0] as { code: string };
    const wrong = code === "000000" ? "111111" : "000000";

    const res = await post("/signup/verify", { email: EMAIL, code: wrong });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({ code: "INVALID_CODE", details: { attempts_left: 4 } });

    let last;
    for (let i = 0; i < 4; i++) last = await post("/signup/verify", { email: EMAIL, code: wrong });
    expect(last!.json().error.code).toBe("TOO_MANY_ATTEMPTS");
    // Even the right code no longer works once blocked.
    expect((await post("/signup/verify", { email: EMAIL, code })).json().error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("does not resend a new code inside the cooldown", async () => {
    await post("/signup/start", { email: EMAIL });
    await post("/signup/start", { email: EMAIL });
    expect(ctx.mailer.outbox).toHaveLength(1);
  });

  it("enforces password rules server-side", async () => {
    await post("/signup/start", { email: EMAIL });
    const cookies = jar();
    cookies.store(await post("/signup/verify", { email: EMAIL, code: (ctx.mailer.outbox[0] as { code: string }).code }, cookies));
    const res = await post("/signup/complete", { firstName: "A", lastName: "B", businessName: "C", password: "weakpass" }, cookies);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details.fields.password).toBeDefined();
  });

  it("requires a verified sign-up ticket", async () => {
    const res = await post("/signup/complete", { firstName: "A", lastName: "B", businessName: "C", password: PASSWORD });
    expect(res.json().error.code).toBe("SIGNUP_TICKET_INVALID");
  });
});

describe("log in", () => {
  it("logs in with correct credentials", async () => {
    await signUp();
    const res = await post("/login", { email: EMAIL, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.cookies.find((c) => c.name === "proxi_session")?.httpOnly).toBe(true);
  });

  it("gives the same error for unknown email and wrong password", async () => {
    await signUp();
    const a = await post("/login", { email: EMAIL, password: "nope" });
    const b = await post("/login", { email: "nobody@example.com", password: "nope" });
    expect(a.json().error.code).toBe("INVALID_CREDENTIALS");
    expect(b.json().error.code).toBe("INVALID_CREDENTIALS");
  });

  it("locks the account after 5 failures", async () => {
    await signUp();
    for (let i = 0; i < 4; i++) await post("/login", { email: EMAIL, password: "wrong" });
    const fifth = await post("/login", { email: EMAIL, password: "wrong" });
    expect(fifth.statusCode).toBe(423);
    const correct = await post("/login", { email: EMAIL, password: PASSWORD });
    expect(correct.json().error.code).toBe("ACCOUNT_LOCKED");
  });

  it("logout revokes the session", async () => {
    const { cookies } = await signUp();
    cookies.store(await post("/logout", {}, cookies));
    const me = await ctx.app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: cookies.header() } });
    expect(me.statusCode).toBe(401);
  });

  it("blocks cross-origin mutations", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: EMAIL, password: PASSWORD },
      headers: { origin: "https://evil.example" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("password reset", () => {
  it("does not reveal whether an account exists", async () => {
    const res = await post("/password/forgot", { email: "nobody@example.com" });
    expect(res.statusCode).toBe(200);
    expect(ctx.mailer.outbox).toHaveLength(0);
  });

  it("resets the password, signs out other devices and invalidates the link", async () => {
    const { cookies: oldDevice } = await signUp();
    await post("/password/forgot", { email: EMAIL });
    const mail = ctx.mailer.outbox.at(-1);
    if (mail?.kind !== "password_reset") throw new Error("no reset mail");
    const token = new URL(mail.url).hash.replace("#token=", "");

    expect((await post("/password/reset/check", { token })).statusCode).toBe(200);
    const res = await post("/password/reset", { token, password: "N3w-password!" });
    expect(res.statusCode).toBe(200);

    const me = await ctx.app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: oldDevice.header() } });
    expect(me.statusCode).toBe(401);
    expect((await post("/password/reset", { token, password: "An0ther-pass!" })).json().error.code).toBe("RESET_TOKEN_INVALID");
    expect((await post("/login", { email: EMAIL, password: "N3w-password!" })).statusCode).toBe(200);
  });
});
