import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

async function seedOrder(reference = "PX-000123", email = "designer@example.com") {
  const business = await db.business.create({ data: { name: `Atelier ${reference}` } });
  const user = await db.user.create({
    data: { email, firstName: "D", lastName: "S", passwordHash: await hashPassword("Str0ng-pass!"), emailVerifiedAt: new Date(), businessId: business.id },
  });
  const customer = await db.customer.create({ data: { businessId: business.id, firstName: "Ada", email: "ada@example.com" } });
  const order = await db.order.create({ data: { businessId: business.id, customerId: customer.id, reference } });
  const token = randomToken();
  await db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: order.id, customerId: customer.id } });
  return { business, user, customer, order, token };
}

const validate = (token: string) =>
  ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } });
const portal = (cookies: ReturnType<typeof jar>) =>
  ctx.app.inject({ method: "GET", url: "/api/v1/customer-portal/session", headers: { cookie: cookies.header() } });

async function designerLogin(email: string) {
  const cookies = jar();
  cookies.store(
    await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Str0ng-pass!" }, headers: { origin: ORIGIN } }),
  );
  return cookies;
}

describe("customer access link", () => {
  it("a valid link opens only its order, via an HttpOnly session", async () => {
    const { token } = await seedOrder();
    const res = await validate(token);
    expect(res.statusCode).toBe(200);
    expect(res.json().data.order.reference).toBe("PX-000123");
    expect(JSON.stringify(res.json())).not.toContain(token);

    const cookies = jar();
    cookies.store(res);
    const me = await portal(cookies);
    expect(me.json().data.order.reference).toBe("PX-000123");
  });

  it("stores only a hash of the token", async () => {
    const { token } = await seedOrder();
    const row = await db.customerAccessToken.findFirstOrThrow();
    expect(row.tokenHash).not.toBe(token);
    expect(row.tokenHash).toBe(hashToken(token));
  });

  it("an invalid link exposes no order data", async () => {
    await seedOrder();
    const res = await validate(randomToken());
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("INVALID_ACCESS_LINK");
    expect(res.body).not.toContain("PX-");
  });

  it("archived orders cannot be opened", async () => {
    const { order, token } = await seedOrder();
    await db.order.update({ where: { id: order.id }, data: { status: "archived" } });
    expect((await validate(token)).json().error.code).toBe("ORDER_UNAVAILABLE");
  });

  it("regenerating a link invalidates the old link and live sessions immediately", async () => {
    const { order, token, user } = await seedOrder();
    const customer = jar();
    customer.store(await validate(token));
    expect((await portal(customer)).statusCode).toBe(200);

    const designer = await designerLogin(user.email);
    const regen = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/orders/${order.id}/access-link`,
      payload: {},
      headers: { origin: ORIGIN, cookie: designer.header() },
    });
    expect(regen.statusCode).toBe(200);
    const newToken = new URL(regen.json().data.url).hash.slice(1);

    expect((await portal(customer)).statusCode).toBe(401);
    expect((await validate(token)).json().error.code).toBe("ACCESS_REVOKED");
    expect((await validate(newToken)).statusCode).toBe(200);
  });

  it("revocation is enforced immediately", async () => {
    const { order, token, user } = await seedOrder();
    const customer = jar();
    customer.store(await validate(token));
    const designer = await designerLogin(user.email);
    await ctx.app.inject({
      method: "POST",
      url: `/api/v1/orders/${order.id}/access-link/revoke`,
      payload: {},
      headers: { origin: ORIGIN, cookie: designer.header() },
    });
    expect((await portal(customer)).json().error.code).toBe("SESSION_EXPIRED");
    expect((await validate(token)).json().error.code).toBe("ACCESS_REVOKED");
  });

  it("a designer cannot manage another business's order links", async () => {
    const a = await seedOrder("PX-A", "a@example.com");
    const b = await seedOrder("PX-B", "b@example.com");
    const designerA = await designerLogin(a.user.email);
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/orders/${b.order.id}/access-link`,
      payload: {},
      headers: { origin: ORIGIN, cookie: designerA.header() },
    });
    expect(res.statusCode).toBe(404);
  });
});
