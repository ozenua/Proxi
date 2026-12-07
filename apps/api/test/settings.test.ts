import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Mail } from "../src/lib/mailer.js";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";
import { describeDevice } from "../src/settings/routes.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const PASSWORD = "Str0ng-pass!";
const key = () => `k_${randomToken(8)}`;
const outbox = () => (ctx.mailer as unknown as { outbox: Mail[] }).outbox;

async function login(email: string, password = PASSWORD, userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36") {
  const cookies = jar();
  const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password }, headers: { origin: ORIGIN, "user-agent": userAgent } });
  cookies.store(res);
  const call = (method: Method, url: string, payload?: unknown) => ctx.app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header() } });
  return Object.assign(call, { res });
}

async function designer(email = "oz@studio.co") {
  const business = await db.business.create({ data: { name: "Oz Studio", setupStatus: "completed", phone: "+234 901 438 5683", website: "https://ozstudio.co/" } });
  const user = await db.user.create({ data: { email, firstName: "Oz", lastName: "Designer", passwordHash: await hashPassword(PASSWORD), emailVerifiedAt: new Date(), businessId: business.id } });
  return { business, user, call: await login(email) };
}

/** A published order with a working customer link, signed in as the customer. */
async function portalOrder(businessId: string, overrides: Record<string, unknown> = {}) {
  const customer = await db.customer.create({ data: { businessId, firstName: "Ada", lastName: "Okafor", email: `ada+${randomToken(4)}@example.com` } });
  const order = await db.order.create({ data: { businessId, customerId: customer.id, reference: `ORD-${randomToken(3)}`, title: "Wedding", status: "active", publishedAt: new Date(), ...overrides } });
  const token = randomToken();
  await db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: order.id, customerId: customer.id } });
  const cookies = jar();
  const validate = () => ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } });
  cookies.store(await validate());
  const portal = (method: Method, url: string, payload?: unknown) => ctx.app.inject({ method, url: `/api/v1/customer-portal${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header() } });
  return { order, customer, portal, validate };
}

const ADAEZE = { first_name: "Adaeze", last_name: "Okafor", email: "adaeze@example.com" };
const BUSINESS = {
  name: "Oz Studio",
  category: "Fashion & tailoring",
  description: "Bespoke bridal pieces",
  location: "Lekki, Lagos",
  brand_color: "#111111",
  contact_email: "hello@ozstudio.co",
  phone: "+234 901 438 5683",
  address: "14 Admiralty Way, Lekki",
  website: "ozstudio.co",
  instagram: "ozstudio",
  show_email: true,
  show_phone: false,
  show_address: false,
  show_website: true,
  show_instagram: false,
};

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("settings", () => {
  it("loads every section with sensible defaults", async () => {
    const { call } = await designer();
    const res = await call("GET", "/settings");
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.account).toMatchObject({ full_name: "Oz Designer", email: "oz@studio.co", pending_email: null, status: "active" });
    expect(data.preferences).toEqual({ currency: "NGN", time_zone: "Africa/Lagos", date_format: "DD/MM/YYYY", time_format: "12h", measurement_unit: "cm", reference_prefix: "ORD", landing_page: "overview" });
    expect(data.notifications.prefs.security).toEqual({ in_app: true, email: true });
    expect(data.notifications.prefs.comments).toEqual({ in_app: true, email: false });
    expect(data.portal).toMatchObject({ show_production: true, show_measurements: false });
    // Phone and website were already public; new details start as Business only.
    expect(data.business).toMatchObject({ show_phone: true, show_website: true, show_email: false, show_address: false, show_instagram: false });
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/settings", headers: { origin: ORIGIN } })).statusCode).toBe(401);
  });

  it("updates the account and confirms a new email before using it", async () => {
    const { call } = await designer();
    const bad = await call("PUT", "/settings/account", { full_name: " ", phone: { dial: "+234", number: "0901 438" }, email: "oz@studio.co" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.details.fields).toMatchObject({ full_name: "Full name is required.", phone: expect.stringMatching(/incomplete/) });

    const res = await call("PUT", "/settings/account", { full_name: "Ozenua O. Oluwatobi", phone: { dial: "+234", number: "0901 438 5683" }, email: "oz@newstudio.co" });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ first_name: "Ozenua", last_name: "O. Oluwatobi", email: "oz@studio.co", pending_email: "oz@newstudio.co", email_verification_sent: true, phone: { dial: "+234", number: "9014385683" } });
    const mail = outbox().find((m) => m.kind === "email_change")!;
    expect(mail.to).toBe("oz@newstudio.co");

    // Still signs in with the old email until confirmed.
    expect((await login("oz@newstudio.co")).res.statusCode).toBe(401);
    const token = (mail as { url: string }).url.split("#token=")[1]!;
    expect((await ctx.app.inject({ method: "POST", url: "/api/v1/auth/email/confirm", payload: { token: "x".repeat(32) }, headers: { origin: ORIGIN } })).statusCode).toBe(400);
    const confirm = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/email/confirm", payload: { token }, headers: { origin: ORIGIN } });
    expect(confirm.json().data).toEqual({ email: "oz@newstudio.co" });
    expect(outbox().find((m) => m.kind === "security_alert")).toMatchObject({ to: "oz@studio.co", change: "email_changed", newEmail: "oz@newstudio.co" });
    expect((await login("oz@newstudio.co")).res.statusCode).toBe(200);
    // The link only works once.
    expect((await ctx.app.inject({ method: "POST", url: "/api/v1/auth/email/confirm", payload: { token }, headers: { origin: ORIGIN } })).statusCode).toBe(400);
  });

  it("refuses an email that already has an account", async () => {
    const { call, business } = await designer();
    await db.user.create({ data: { email: "taken@studio.co", firstName: "T", lastName: "T", passwordHash: "x", emailVerifiedAt: new Date(), businessId: business.id } });
    const res = await call("PUT", "/settings/account", { full_name: "Oz Designer", phone: null, email: "taken@studio.co" });
    expect(res.json().error.details.fields.email).toBe("This email already has a Proxi account.");
  });

  it("shows customers only the contact details marked visible", async () => {
    const { call, business } = await designer();
    const res = await call("PUT", "/settings/business", BUSINESS);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ website: "https://ozstudio.co/", instagram: "@ozstudio", contact_email: "hello@ozstudio.co" });
    expect((await call("PUT", "/settings/business", { ...BUSINESS, instagram: "not a handle!" })).json().error.details.fields.instagram).toMatch(/Instagram/);

    const { portal } = await portalOrder(business.id);
    const seen = (await portal("GET", "")).json().data.business;
    expect(seen).toMatchObject({ name: "Oz Studio", email: "hello@ozstudio.co", website: "https://ozstudio.co/", phone: null, address: null, instagram: null, description: "Bespoke bridal pieces" });
  });

  it("saves workspace preferences; new orders use the reference prefix", async () => {
    const { call } = await designer();
    const prefs = { currency: "GHS", time_zone: "Africa/Accra", date_format: "YYYY-MM-DD", time_format: "24h", measurement_unit: "in", reference_prefix: "prx", landing_page: "orders" };
    expect((await call("PUT", "/settings/preferences", { ...prefs, reference_prefix: "P1" })).statusCode).toBe(400);
    expect((await call("PUT", "/settings/preferences", { ...prefs, time_zone: "Mars/Base" })).statusCode).toBe(400);
    const res = await call("PUT", "/settings/preferences", prefs);
    expect(res.json().data).toMatchObject({ reference_prefix: "PRX", landing_page: "orders", time_format: "24h" });
    expect((await call("GET", "/auth/me")).json().data.business).toMatchObject({ landing_page: "orders", time_format: "24h", currency: "GHS" });
    const draft = await call("POST", "/orders/drafts", { customer: ADAEZE });
    expect(draft.json().data.order.reference).toBe("PRX-0001");
  });

  it("notification preferences control emails and the unread count", async () => {
    const { call, business } = await designer();
    const { portal } = await portalOrder(business.id);
    await portal("POST", "/messages", { body: "Hello", client_key: key() });
    expect(outbox().filter((m) => m.kind === "designer_notification")).toHaveLength(1);
    const before = (await call("GET", "/activity/unread")).json().data.unread;
    expect(before).toBeGreaterThanOrEqual(1);

    const prefs = (await call("GET", "/settings")).json().data.notifications.prefs;
    // Locked rows can't be turned off.
    const res = await call("PUT", "/settings/notifications", { prefs: { ...prefs, customer_message: { in_app: false, email: false }, security: { in_app: false, email: false } } });
    expect(res.json().data.prefs).toMatchObject({ customer_message: { in_app: false, email: false }, security: { in_app: true, email: true } });

    await portal("POST", "/messages", { body: "Again", client_key: key() });
    expect(outbox().filter((m) => m.kind === "designer_notification")).toHaveLength(1);
    expect((await call("GET", "/activity/unread")).json().data.unread).toBe(before - 1);
    const feed = (await call("GET", "/activity?category=messages")).json().data.events as Array<{ read: boolean }>;
    expect(feed.every((e) => e.read)).toBe(true);
    expect((await call("PUT", "/settings/notifications", { prefs: { nope: { in_app: true, email: true } } })).statusCode).toBe(400);
  });

  it("portal defaults apply to new orders only, and hidden sections are refused", async () => {
    const { call, business } = await designer();
    const existing = await portalOrder(business.id);
    const res = await call("PUT", "/settings/portal", { welcome: "Hi {first name}, welcome!", show_production: true, show_designs: true, show_fittings: true, show_payments: false, show_collection: true, show_measurements: true });
    expect(res.statusCode).toBe(200);

    // Existing orders keep their own settings.
    expect((await existing.portal("GET", "/payments")).statusCode).toBe(200);
    expect((await existing.portal("GET", "")).json().data.welcome).toBe("Hi Ada, welcome!");

    const draft = (await call("POST", "/orders/drafts", { customer: ADAEZE })).json().data.order;
    const created = await db.order.findUniqueOrThrow({ where: { id: draft.id } });
    expect(created).toMatchObject({ showPayments: false, showProduction: true, measurementsVisible: true });

    const later = await portalOrder(business.id, { showPayments: false });
    expect((await later.portal("GET", "/payments")).statusCode).toBe(404);
    expect((await later.portal("GET", "")).json().data.sections).toMatchObject({ payments: false, production: true });

    // The designer can still change one order from its Customer access panel.
    const sections = { production: true, designs: true, fittings: true, payments: true, collection: true, measurements: false };
    expect((await call("PUT", `/orders/${later.order.id}/portal-sections`, sections)).json().data.sections).toEqual(sections);
    expect((await later.portal("GET", "/payments")).statusCode).toBe(200);
  });

  it("changes the password and signs out other devices", async () => {
    const { call } = await designer();
    const phone = await login("oz@studio.co", PASSWORD, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1");
    const sessions = (await call("GET", "/settings/sessions")).json().data.sessions as Array<{ id: string; device: string; kind: string; current: boolean }>;
    expect(sessions).toHaveLength(2);
    expect(sessions.find((x) => x.current)!.device).toBe("Chrome on macOS");
    expect(sessions.find((x) => !x.current)).toMatchObject({ device: "Safari on iPhone", kind: "mobile" });

    const wrong = await call("POST", "/settings/password", { current_password: "nope", new_password: "N3w-pass!word" });
    expect(wrong.json().error.details.fields.current_password).toBe("That password isn’t right.");
    expect((await call("POST", "/settings/password", { current_password: PASSWORD, new_password: "weak" })).statusCode).toBe(400);
    expect((await call("POST", "/settings/password", { current_password: PASSWORD, new_password: "N3w-pass!word" })).statusCode).toBe(200);
    expect(outbox().find((m) => m.kind === "security_alert")).toMatchObject({ change: "password_changed" });

    expect((await phone("GET", "/auth/me")).statusCode).toBe(401);
    expect((await call("GET", "/auth/me")).statusCode).toBe(200);
    expect((await login("oz@studio.co", "N3w-pass!word")).res.statusCode).toBe(200);
    expect((await call("GET", "/settings")).json().data.security.password_changed_at).not.toBeNull();
  });

  it("signs out one session, or all others, but never someone else's", async () => {
    const { call } = await designer();
    const second = await login("oz@studio.co");
    await login("oz@studio.co");
    const other = await designer("ade@other.co");
    const mine = (await call("GET", "/settings/sessions")).json().data.sessions as Array<{ id: string; current: boolean }>;
    const current = mine.find((x) => x.current)!;
    const notCurrent = mine.filter((x) => !x.current);

    expect((await call("POST", `/settings/sessions/${current.id}/revoke`, {})).statusCode).toBe(409);
    expect((await other.call("POST", `/settings/sessions/${notCurrent[0]!.id}/revoke`, {})).statusCode).toBe(404);
    expect((await call("POST", `/settings/sessions/${notCurrent[0]!.id}/revoke`, {})).statusCode).toBe(200);
    expect((await call("POST", "/settings/sessions/revoke-others", {})).json().data.revoked).toBe(1);
    expect((await second("GET", "/auth/me")).statusCode).toBe(401);
    expect((await call("GET", "/settings/sessions")).json().data.sessions).toHaveLength(1);
  });

  it("deactivation pauses customer links until the designer signs in again", async () => {
    const { call, business } = await designer();
    const { portal, validate } = await portalOrder(business.id);
    expect((await call("GET", "/settings")).json().data.security.active_orders).toBe(1);

    expect((await call("POST", "/settings/deactivate", { password: "wrong" })).json().error.details.fields.password).toBe("That password isn’t right.");
    expect((await call("POST", "/settings/deactivate", { password: PASSWORD })).statusCode).toBe(200);
    expect((await call("GET", "/auth/me")).statusCode).toBe(401);
    expect((await portal("GET", "")).statusCode).not.toBe(200);
    expect((await validate()).json().error).toMatchObject({ code: "ORDER_UNAVAILABLE" });
    // Data is kept.
    expect(await db.order.count({ where: { businessId: business.id } })).toBe(1);

    const back = await login("oz@studio.co");
    expect(back.res.json().data.reactivated).toBe(true);
    expect((await validate()).statusCode).toBe(200);
  });

  it("uploads and removes a profile photo", async () => {
    const { call } = await designer();
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const up = await ctx.app.inject({ method: "PUT", url: "/api/v1/settings/account/photo", payload: png, headers: { origin: ORIGIN, cookie: call.res.cookies.map((c) => `${c.name}=${c.value}`).join("; "), "content-type": "image/png" } });
    expect(up.json().data.photo_url).toMatch(/^\/api\/v1\/settings\/account\/photo\?v=/);
    expect((await call("GET", "/settings/account/photo")).headers["content-type"]).toBe("image/png");
    expect((await call("GET", "/auth/me")).json().data.user.photo_url).toMatch(/photo/);
    expect((await call("DELETE", "/settings/account/photo")).json().data.photo_url).toBeNull();
  });
});

describe("describeDevice", () => {
  it("names common browsers", () => {
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0")).toEqual({ name: "Edge on Windows", kind: "desktop" });
    expect(describeDevice(null)).toEqual({ name: "Unknown device", kind: "desktop" });
  });
});
