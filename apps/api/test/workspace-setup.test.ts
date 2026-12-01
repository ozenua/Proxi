import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;
let cookies: ReturnType<typeof jar>;

const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
  const business = await db.business.create({ data: { name: "Oz Studio" } });
  await db.user.create({
    data: {
      email: "oz@ozstudio.co",
      firstName: "Ozenua",
      lastName: "Oluwatobi",
      passwordHash: await hashPassword("Str0ng-pass!"),
      emailVerifiedAt: new Date(),
      businessId: business.id,
    },
  });
  cookies = jar();
  const login = await ctx.app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email: "oz@ozstudio.co", password: "Str0ng-pass!" },
    headers: { origin: ORIGIN },
  });
  cookies.store(login);
});
afterAll(() => db.$disconnect());

function call(method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) {
  return ctx.app.inject({
    method,
    url: `/api/v1/workspace${url}`,
    payload: payload as string,
    headers: { origin: ORIGIN, cookie: cookies.header(), ...headers },
  });
}

describe("workspace setup", () => {
  it("requires a signed-in designer", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/v1/workspace/setup" });
    expect(res.statusCode).toBe(401);
  });

  it("starts pending with defaults, and /me reports the setup status", async () => {
    const res = await call("GET", "/setup");
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.status).toBe("pending");
    expect(data.steps).toEqual({ business_profile: false, brand_identity: false, preferences: false });
    expect(data.business).toMatchObject({ currency: "NGN", time_zone: "Africa/Lagos", date_format: "DD/MM/YYYY", logo: null });

    const me = await ctx.app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: cookies.header() } });
    expect(me.json().data.business.setup_status).toBe("pending");
  });

  it("saves the business profile and normalises the website", async () => {
    const res = await call("PUT", "/setup/business-profile", {
      category: "Fashion & tailoring",
      description: "Bespoke agbada and bridal wear.",
      phone: "+234  901 438 5683",
      website: "ozstudio.co",
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.steps.business_profile).toBe(true);
    expect(data.business).toMatchObject({ phone: "+234 901 438 5683", website: "https://ozstudio.co/" });
  });

  it("returns field errors for an invalid business profile", async () => {
    const res = await call("PUT", "/setup/business-profile", {
      category: "Plumbing",
      description: " ",
      phone: "abc",
      website: "javascript:alert(1)",
    });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().error.details.fields).sort()).toEqual(["category", "description", "phone", "website"]);
  });

  it("saves brand identity and preferences, rejecting unknown values", async () => {
    const brand = await call("PUT", "/setup/brand-identity", { display_name: "Oz Studio", brand_color: "#1f9d55" });
    expect(brand.json().data.business.brand_color).toBe("#1F9D55");

    const badColor = await call("PUT", "/setup/brand-identity", { display_name: "Oz Studio", brand_color: "green" });
    expect(badColor.statusCode).toBe(400);

    const prefs = await call("PUT", "/setup/preferences", { currency: "GHS", time_zone: "Africa/Accra", date_format: "YYYY-MM-DD" });
    expect(prefs.json().data.steps.preferences).toBe(true);

    const badPrefs = await call("PUT", "/setup/preferences", { currency: "BTC", time_zone: "Mars/Olympus", date_format: "D/M" });
    expect(Object.keys(badPrefs.json().error.details.fields).sort()).toEqual(["currency", "date_format", "time_zone"]);
  });

  it("uploads, serves and removes a logo, and rejects non-images", async () => {
    const up = await call("PUT", "/logo", PNG_1x1, { "content-type": "image/png", "x-file-name": encodeURIComponent("oz studio logo.png") });
    expect(up.statusCode).toBe(200);
    const logo = up.json().data.business.logo;
    expect(logo).toMatchObject({ name: "oz studio logo.png", size: PNG_1x1.length, type: "image/png" });

    const get = await ctx.app.inject({ method: "GET", url: logo.url, headers: { cookie: cookies.header() } });
    expect(get.statusCode).toBe(200);
    expect(get.headers["content-type"]).toBe("image/png");
    expect(get.rawPayload.equals(PNG_1x1)).toBe(true);

    // Declared as PNG but isn't one.
    const fake = await call("PUT", "/logo", Buffer.from("<svg onload=alert(1)>"), { "content-type": "image/png" });
    expect(fake.statusCode).toBe(415);
    // SVG is not accepted at all.
    const svg = await call("PUT", "/logo", "<svg/>", { "content-type": "image/svg+xml" });
    expect(svg.statusCode).toBe(415);

    const del = await call("DELETE", "/logo");
    expect(del.json().data.business.logo).toBeNull();
  });

  it("rejects a logo over the size limit", async () => {
    const big = Buffer.concat([PNG_1x1, Buffer.alloc(2 * 1024 * 1024)]);
    const res = await call("PUT", "/logo", big, { "content-type": "image/png" });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe("FILE_TOO_LARGE");
  });

  it("finishes or skips setup", async () => {
    const skip = await call("POST", "/setup/finish", { outcome: "skipped" });
    expect(skip.json().data.status).toBe("skipped");
    const done = await call("POST", "/setup/finish", { outcome: "completed" });
    expect(done.json().data.status).toBe("completed");
  });

  it("blocks cross-origin writes", async () => {
    const res = await call("POST", "/setup/finish", { outcome: "skipped" }, { origin: "https://evil.example" });
    expect(res.statusCode).toBe(403);
  });
});
