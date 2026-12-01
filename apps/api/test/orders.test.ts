import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;

async function designer(email: string, businessName: string) {
  const business = await db.business.create({ data: { name: businessName } });
  await db.user.create({
    data: {
      email,
      firstName: "Oz",
      lastName: "Designer",
      passwordHash: await hashPassword("Str0ng-pass!"),
      emailVerifiedAt: new Date(),
      businessId: business.id,
    },
  });
  const cookies = jar();
  cookies.store(
    await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password: "Str0ng-pass!" },
      headers: { origin: ORIGIN },
    }),
  );
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) =>
    ctx.app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header() } });
  return { business, call };
}

const ADAEZE = {
  first_name: "Adaeze",
  last_name: "Okafor",
  email: "  Adaeze.Okafor@Gmail.com ",
  phone: { dial: "+234", number: "0803 114 2290" },
  whatsapp: null,
  notes: "Prefers WhatsApp. Bride — wedding on 14 Feb.",
};

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("overview", () => {
  it("is empty for a new workspace", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const res = await call("GET", "/overview");
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ customers: 0, draft: null, recent_orders: [], orders: { draft: 0, active: 0 } });
  });
});

describe("customer step and draft orders", () => {
  it("creates a customer and a draft order, normalising email and phone", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const res = await call("POST", "/orders/drafts", { customer: ADAEZE });
    expect(res.statusCode).toBe(200);
    const order = res.json().data.order;
    expect(order).toMatchObject({ status: "draft", steps_done: 1, steps_total: 7, next_step: "Order details" });
    expect(order.reference).toMatch(/^PX-\d{6}$/);
    expect(order.customer).toMatchObject({ name: "Adaeze Okafor", email: "adaeze.okafor@gmail.com" });

    const draft = await call("GET", `/orders/${order.id}/draft`);
    expect(draft.json().data.customer.phone).toEqual({ dial: "+234", number: "8031142290" });

    const overview = (await call("GET", "/overview")).json().data;
    expect(overview.customers).toBe(1);
    expect(overview.draft.id).toBe(order.id);
  });

  it("returns field errors", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const res = await call("POST", "/orders/drafts", {
      customer: { first_name: " ", last_name: "Okafor", email: "adaeze@gmail", phone: { dial: "+234", number: "803 11" } },
    });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().error.details.fields).sort()).toEqual(["customer.email", "customer.first_name", "customer.phone"]);
    expect(res.json().error.details.fields["customer.phone"]).toBe("This phone number looks incomplete.");
  });

  it("never silently duplicates a customer", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const first = (await call("POST", "/orders/drafts", { customer: ADAEZE })).json().data.order;

    const lookup = await call("GET", "/customers/lookup?email=ADAEZE.okafor@gmail.com");
    expect(lookup.json().data.customer).toMatchObject({ id: first.customer.id, first_name: "Adaeze" });

    const dup = await call("POST", "/orders/drafts", { customer: { ...ADAEZE, email: "adaeze.okafor@gmail.com" } });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("CUSTOMER_EXISTS");
    expect(dup.json().error.details.customer.id).toBe(first.customer.id);

    // "Use this customer"
    const reuse = await call("POST", "/orders/drafts", { customer: ADAEZE, customer_id: first.customer.id });
    expect(reuse.json().data.order.customer.id).toBe(first.customer.id);
    // "Create new instead"
    const fresh = await call("POST", "/orders/drafts", { customer: ADAEZE, allow_duplicate: true });
    expect(fresh.json().data.order.customer.id).not.toBe(first.customer.id);
    expect(await db.customer.count()).toBe(2);
  });

  it("edits the customer on a draft and deletes the draft but keeps the customer", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const order = (await call("POST", "/orders/drafts", { customer: ADAEZE })).json().data.order;

    const edit = await call("PUT", `/orders/${order.id}/draft/customer`, { customer: { ...ADAEZE, first_name: "Ada" } });
    expect(edit.json().data.customer.first_name).toBe("Ada");

    const del = await call("DELETE", `/orders/${order.id}`);
    expect(del.statusCode).toBe(200);
    expect(await db.order.count()).toBe(0);
    expect(await db.customer.count()).toBe(1);
  });
});

describe("orders list", () => {
  it("filters, searches and stays within the business", async () => {
    const oz = await designer("oz@ozstudio.co", "Oz Studio");
    const other = await designer("ade@atelier.co", "Atelier");
    const draft = (await oz.call("POST", "/orders/drafts", { customer: ADAEZE })).json().data.order;
    await db.order.create({
      data: { businessId: oz.business.id, customerId: draft.customer.id, reference: "PX-000777", title: "Wedding Agbada set", status: "active" },
    });
    await other.call("POST", "/orders/drafts", { customer: { ...ADAEZE, first_name: "Bola" } });

    const all = (await oz.call("GET", "/orders")).json().data;
    expect(all.total).toBe(2);

    const active = (await oz.call("GET", "/orders?status=active")).json().data;
    expect(active.orders.map((o: { reference: string }) => o.reference)).toEqual(["PX-000777"]);

    const search = (await oz.call("GET", "/orders?q=agbada")).json().data;
    expect(search.total).toBe(1);

    // Another business can't see, edit or reuse Oz Studio's records.
    expect((await other.call("GET", `/orders/${draft.id}/draft`)).statusCode).toBe(404);
    expect((await other.call("DELETE", `/orders/${draft.id}`)).statusCode).toBe(404);
    const steal = await other.call("POST", "/orders/drafts", { customer: ADAEZE, customer_id: draft.customer.id });
    expect(steal.statusCode).toBe(404);
  });

  it("only drafts can be deleted, and drafts can't get a customer link", async () => {
    const { business, call } = await designer("oz@ozstudio.co", "Oz Studio");
    const draft = (await call("POST", "/orders/drafts", { customer: ADAEZE })).json().data.order;
    const link = await call("POST", `/orders/${draft.id}/access-link`, {});
    expect(link.statusCode).toBe(409);

    const active = await db.order.create({
      data: { businessId: business.id, customerId: draft.customer.id, reference: "PX-000778", status: "active" },
    });
    expect((await call("DELETE", `/orders/${active.id}`)).statusCode).toBe(409);
  });
});
