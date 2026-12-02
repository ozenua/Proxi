import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function designer(email: string, businessName: string) {
  const business = await db.business.create({ data: { name: businessName, setupStatus: "completed" } });
  await db.user.create({ data: { email, firstName: "Oz", lastName: "Designer", passwordHash: await hashPassword("Str0ng-pass!"), emailVerifiedAt: new Date(), businessId: business.id } });
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Str0ng-pass!" }, headers: { origin: ORIGIN } }));
  const call = (method: Method, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header(), ...headers } });
  return { business, call, cookies };
}

/** A published order with one garment, two stages and a customer link. */
async function publishedOrder(businessId: string, reference = "ORD-0001") {
  const customer = await db.customer.create({ data: { businessId, firstName: "Adaeze", lastName: "Okafor", email: `adaeze+${reference}@example.com`, phone: "+234 8031142290" } });
  const order = await db.order.create({
    data: {
      businessId,
      customerId: customer.id,
      reference,
      title: "Wedding outfits",
      status: "active",
      publishedAt: new Date(),
      currency: "NGN",
      totalPrice: 100_000,
      garments: { create: [{ position: 0, name: "Agbada", category: "Traditional wear", type: "Agbada" }] },
      stages: { create: [{ position: 0, name: "Cutting" }, { position: 1, name: "Sewing" }] },
    },
    include: { garments: true, stages: true },
  });
  const token = randomToken();
  await db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: order.id, customerId: customer.id } });
  return { customer, order, token };
}

async function portalAs(token: string) {
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } }));
  return (method: Method, url: string, payload?: unknown) =>
    ctx.app.inject({ method, url: `/api/v1/customer-portal${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header() } });
}

const upload = (call: Awaited<ReturnType<typeof designer>>["call"], url: string, headers: Record<string, string> = {}) =>
  call("POST", url, PNG, { "content-type": "image/png", "x-file-name": "sketch.png", ...headers });

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("order workspace", () => {
  it("opens an order only inside the designer's business", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const other = await designer("ade@other.co", "Other");
    const { order } = await publishedOrder(oz.business.id);

    const res = await oz.call("GET", `/orders/${order.id}`);
    expect(res.statusCode).toBe(200);
    expect(res.json().data.order).toMatchObject({ reference: "ORD-0001", customer: { name: "Adaeze Okafor" }, garment_count: 1, access: "link_active" });

    // Another business gets the same 404 as a missing order, on every section.
    for (const path of ["", "/overview", "/garments", "/designs", "/payments", "/activity"]) {
      expect((await other.call("GET", `/orders/${order.id}${path}`)).statusCode).toBe(404);
    }
    expect((await ctx.app.inject({ method: "GET", url: `/api/v1/orders/${order.id}` })).statusCode).toBe(401);
  });

  it("refuses child IDs that belong to another order", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const a = await publishedOrder(oz.business.id, "ORD-0001");
    const b = await publishedOrder(oz.business.id, "ORD-0002");
    const garmentOfB = b.order.garments[0]!.id;
    expect((await oz.call("GET", `/orders/${a.order.id}/garments/${garmentOfB}`)).statusCode).toBe(404);
    expect((await oz.call("PATCH", `/orders/${a.order.id}/garments/${garmentOfB}`, { name: "Hijack" })).statusCode).toBe(404);
    expect((await oz.call("PATCH", `/orders/${a.order.id}/production-stages/${b.order.stages[0]!.id}`, { status: "completed" })).statusCode).toBe(404);
    // Linking a design to another order's garment is refused too.
    expect((await upload(oz.call, `/orders/${a.order.id}/designs?garment_id=${garmentOfB}`)).statusCode).toBe(400);
  });

  it("keeps design versions distinct; a new version needs fresh approval", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order, token } = await publishedOrder(oz.business.id);
    const created = (await upload(oz.call, `/orders/${order.id}/designs?title=Front`)).json().data.design;
    expect(created).toMatchObject({ visibility: "business", status: "draft", version: 1 });

    const portal = await portalAs(token);
    // Private until shared.
    expect((await portal("GET", "/designs")).json().data.designs).toHaveLength(0);

    const review = await oz.call("POST", `/orders/${order.id}/designs/${created.id}/review`, {});
    expect(review.json().data.design).toMatchObject({ visibility: "customer", status: "awaiting" });
    expect(ctx.mailer.outbox.at(-1)).toMatchObject({ kind: "customer_update", summary: "shared “Front” for your review" });

    expect((await portal("POST", `/designs/${created.id}/approve`, { version: 1, confirmed: true })).statusCode).toBe(200);
    expect((await oz.call("POST", `/orders/${order.id}/designs/${created.id}/review`, {})).statusCode).toBe(409);

    const v2 = (await upload(oz.call, `/orders/${order.id}/designs/${created.id}/versions`, { "x-version-note": "Wider sleeves" })).json().data.design;
    expect(v2).toMatchObject({ version: 2, status: "awaiting", designer_note: "Wider sleeves" });
    expect(v2.versions.map((v: { version: number; state: string }) => [v.version, v.state])).toEqual([
      [2, "awaiting"],
      [1, "approved"],
    ]);
    // The old version's file is still downloadable.
    expect((await oz.call("GET", `/orders/${order.id}/designs/${created.id}/versions/1/content`)).statusCode).toBe(200);
    // Approving the old version is stale.
    expect((await portal("POST", `/designs/${created.id}/approve`, { version: 1, confirmed: true })).statusCode).toBe(409);
  });

  it("keeps internal notes and hidden stages out of the portal", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order, token } = await publishedOrder(oz.business.id);
    const [cutting, sewing] = order.stages;
    await oz.call("PATCH", `/orders/${order.id}/production-stages/${cutting!.id}`, { status: "completed", note: "SECRET STAGE NOTE", customer_update: "Pattern cut!" });
    await oz.call("PATCH", `/orders/${order.id}/production-stages/${sewing!.id}`, { visible: false });
    await oz.call("POST", `/orders/${order.id}/fittings`, { title: "First fitting", starts_at: new Date(Date.now() + 86_400_000).toISOString(), internal_note: "SECRET FITTING NOTE", garment_ids: [order.garments[0]!.id] });

    const ws = (await oz.call("GET", `/orders/${order.id}/production-stages`)).json().data;
    expect(ws.progress).toMatchObject({ completed: 1, total: 2 });

    const portal = await portalAs(token);
    const production = await portal("GET", "/production");
    expect(production.body).not.toContain("SECRET");
    expect(production.json().data.stages.map((s: { name: string }) => s.name)).toEqual(["Cutting"]);
    expect(production.json().data.stages[0].update).toBe("Pattern cut!");
    expect(production.json().data.fittings).toHaveLength(1);
    for (const m of ctx.mailer.outbox) expect(JSON.stringify(m)).not.toContain("SECRET");
  });

  it("validates adjustment transitions and keeps the original request", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order, token } = await publishedOrder(oz.business.id);
    const portal = await portalAs(token);
    const adj = (await portal("POST", "/adjustments", { title: "Take in the waist", description: "Too loose", garment_id: order.garments[0]!.id })).json().data.adjustment;

    const overview = (await oz.call("GET", `/orders/${order.id}/overview`)).json().data;
    expect(overview.pending_actions.map((p: { type: string }) => p.type)).toContain("adjustment");

    expect((await oz.call("PATCH", `/orders/${order.id}/adjustments/${adj.id}`, { status: "completed" })).statusCode).toBe(409);
    expect((await oz.call("PATCH", `/orders/${order.id}/adjustments/${adj.id}`, { status: "awaiting_clarification" })).statusCode).toBe(400);
    const asked = await oz.call("PATCH", `/orders/${order.id}/adjustments/${adj.id}`, { status: "awaiting_clarification", message: "How many cm?" });
    expect(asked.json().data.adjustment).toMatchObject({ status: "awaiting_clarification", description: "Too loose", needs_response: false });
    await oz.call("PATCH", `/orders/${order.id}/adjustments/${adj.id}`, { status: "accepted" });
    const done = (await oz.call("PATCH", `/orders/${order.id}/adjustments/${adj.id}`, { status: "in_progress" })).json().data.adjustment;
    expect(done.allowed_statuses).toEqual(["completed"]);
    expect(done.notes.filter((n: { status: string | null }) => n.status).map((n: { status: string }) => n.status)).toEqual(["submitted", "awaiting_clarification", "accepted", "in_progress"]);
  });

  it("records payments idempotently and corrects them with new records", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order } = await publishedOrder(oz.business.id);
    const pay = { amount: 40_000, received_at: "2026-11-20", method: "Cash", client_key: "pay-key-0001" };
    await oz.call("POST", `/orders/${order.id}/payments`, pay);
    const twice = (await oz.call("POST", `/orders/${order.id}/payments`, pay)).json().data;
    expect(twice.payments).toHaveLength(1);
    expect(twice.summary).toMatchObject({ paid: 40_000, balance: 60_000, status: "partially_paid" });

    const pid = twice.payments[0].id;
    expect((await oz.call("POST", `/orders/${order.id}/payments/${pid}/corrections`, { kind: "refund", amount: 10_000, received_at: "2026-11-21", client_key: "refund-key-01" })).statusCode).toBe(400);
    const refunded = (await oz.call("POST", `/orders/${order.id}/payments/${pid}/corrections`, { kind: "refund", amount: 10_000, received_at: "2026-11-21", reason: "Fabric returned", client_key: "refund-key-01" })).json().data;
    expect(refunded.payments.map((p: { amount: number; kind: string }) => [p.amount, p.kind])).toEqual([
      [40_000, "payment"],
      [-10_000, "refund"],
    ]);
    expect(refunded.summary).toMatchObject({ paid: 30_000, balance: 70_000 });
    const events = (await oz.call("GET", `/orders/${order.id}/activity`)).json().data.events;
    expect(events.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(["payment.recorded", "payment.refunded"]));
  });

  it("won't complete an order while a reported problem is open", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order, token } = await publishedOrder(oz.business.id);
    const details = { method: "collection", status: "ready", date: null, window: null, address: "SECRET ADDRESS", address_visible: false, instructions: null, tracking_reference: null };
    await oz.call("PUT", `/orders/${order.id}/fulfillment`, details);
    const portal = await portalAs(token);
    expect((await portal("GET", "/fulfillment")).body).not.toContain("SECRET ADDRESS");

    await portal("POST", "/fulfillment/report-issue", { description: "A button is missing" });
    expect((await oz.call("POST", `/orders/${order.id}/status`, { status: "completed" })).statusCode).toBe(409);
    const f = (await oz.call("GET", `/orders/${order.id}/fulfillment`)).json().data.fulfillment;
    await oz.call("POST", `/orders/${order.id}/fulfillment/issues/${f.issues[0].id}/resolve`, { resolution: "Button sewn on" });
    expect((await oz.call("POST", `/orders/${order.id}/status`, { status: "completed" })).json().data.order.status).toBe("completed");
  });

  it("revokes and regenerates customer access immediately", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order, token } = await publishedOrder(oz.business.id);
    const portal = await portalAs(token);
    expect((await portal("GET", "")).statusCode).toBe(200);

    const regen = (await oz.call("POST", `/orders/${order.id}/customer-access/regenerate`, { send_email: false })).json().data;
    expect(regen.url).toMatch(/\/access#/);
    expect((await portal("GET", "")).statusCode).toBe(401); // old session ends with the old link
    const fresh = await portalAs(regen.url.split("#")[1]);
    expect((await fresh("GET", "")).statusCode).toBe(200);

    const revoked = (await oz.call("POST", `/orders/${order.id}/customer-access/revoke`, {})).json().data.access;
    expect(revoked.state).toBe("revoked");
    expect((await fresh("GET", "")).statusCode).toBe(401);

    // Resend emails a fresh link; no raw token is ever written to the activity log.
    const resent = (await oz.call("POST", `/orders/${order.id}/customer-access/resend`, {})).json().data.access;
    expect(resent.state).toBe("invited");
    const raw = JSON.stringify(await db.activityEvent.findMany());
    expect(raw).not.toContain(token);
    expect(raw).not.toContain(regen.url.split("#")[1]);
  });

  it("gives the designer a read-only portal preview", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order } = await publishedOrder(oz.business.id);
    await db.orderFile.create({ data: { orderId: order.id, kind: "image", title: "Internal mood", visibility: "business", fileName: "b.png", mime: "image/png", size: 1, storageKey: "x" } });
    const res = await oz.call("POST", `/orders/${order.id}/portal-preview`, {});
    oz.cookies.store(res);
    const preview = (method: Method, url: string, payload?: unknown) => oz.call(method, `/customer-portal${url}`, payload);
    const home = await preview("GET", "");
    expect(home.statusCode).toBe(200);
    expect(home.body).not.toContain("Internal mood");
    expect((await preview("GET", "/session")).json().data.session.preview).toBe(true);
    expect((await preview("POST", "/messages", { body: "hi", client_key: "preview-key-1" })).statusCode).toBe(403);
    expect(await db.message.count()).toBe(0);
  });

  it("archives orders as read-only", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order } = await publishedOrder(oz.business.id);
    await oz.call("POST", `/orders/${order.id}/archive`, {});
    expect((await oz.call("PATCH", `/orders/${order.id}`, { title: "New" })).statusCode).toBe(409);
    const restored = (await oz.call("POST", `/orders/${order.id}/restore`, {})).json().data.order;
    expect(restored.status).toBe("active");
  });
});

describe("customers", () => {
  const AMAKA = { first_name: "Amaka", last_name: "Eze", email: "amaka@example.com", phone: { dial: "+234", number: "0803 555 1234" }, whatsapp: null, notes: "PRIVATE CUSTOMER NOTE" };

  it("lists, searches, filters and sorts within the business", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const other = await designer("ade@other.co", "Other");
    await publishedOrder(oz.business.id, "ORD-0001");
    await oz.call("POST", "/customers", AMAKA);
    await other.call("POST", "/customers", { ...AMAKA, first_name: "Hidden" });

    const all = (await oz.call("GET", "/customers")).json().data;
    expect(all.total).toBe(2);
    expect(all.customers.map((c: { first_name: string }) => c.first_name)).not.toContain("Hidden");

    const byPhone = (await oz.call("GET", "/customers?q=0803%20555")).json().data.customers;
    expect(byPhone.map((c: { first_name: string }) => c.first_name)).toEqual(["Amaka"]);
    const byEmail = (await oz.call("GET", "/customers?q=ADAEZE")).json().data.customers;
    expect(byEmail).toHaveLength(1);
    expect((await oz.call("GET", "/customers?q=Hidden")).json().data.total).toBe(0);

    const withOrders = (await oz.call("GET", "/customers?has_orders=yes")).json().data.customers;
    expect(withOrders.map((c: { first_name: string; order_count: number }) => [c.first_name, c.order_count])).toEqual([["Adaeze", 1]]);
    const byName = (await oz.call("GET", "/customers?sort=name")).json().data.customers;
    expect(byName.map((c: { first_name: string }) => c.first_name)).toEqual(["Adaeze", "Amaka"]);
    const active = (await oz.call("GET", "/customers?recent_order_status=active")).json().data.customers;
    expect(active).toHaveLength(1);
  });

  it("warns about likely duplicates without merging", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    await oz.call("POST", "/customers", AMAKA);
    const dup = await oz.call("POST", "/customers", { ...AMAKA, email: "different@example.com" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.details.matches[0]).toMatchObject({ first_name: "Amaka", matched_on: "phone" });
    expect((await oz.call("POST", "/customers", { ...AMAKA, email: "different@example.com", allow_duplicate: true })).statusCode).toBe(200);
    expect(await db.customer.count()).toBe(2);
  });

  it("shows the profile and order history; archiving keeps orders", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { customer, order } = await publishedOrder(oz.business.id);
    const profile = (await oz.call("GET", `/customers/${customer.id}`)).json().data.customer;
    expect(profile).toMatchObject({ order_count: 1, open_order_count: 1, latest_order: { id: order.id } });
    const history = (await oz.call("GET", `/customers/${customer.id}/orders`)).json().data;
    expect(history.orders[0]).toMatchObject({ id: order.id, garment_count: 1, payments: { total: 100_000 } });

    expect((await oz.call("POST", `/customers/${customer.id}/archive`, { archived: true })).statusCode).toBe(409);
    await db.order.update({ where: { id: order.id }, data: { status: "completed" } });
    const archived = (await oz.call("POST", `/customers/${customer.id}/archive`, { archived: true })).json().data.customer;
    expect(archived.archived_at).not.toBeNull();
    expect((await oz.call("GET", "/customers")).json().data.total).toBe(0);
    expect((await oz.call("GET", "/customers?archived=only")).json().data.total).toBe(1);
    expect((await oz.call("GET", `/orders/${order.id}`)).statusCode).toBe(200);
  });

  it("edits contact details without changing an issued link", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { customer, token } = await publishedOrder(oz.business.id);
    const res = await oz.call("PATCH", `/customers/${customer.id}`, { ...AMAKA, first_name: "Adaeze", email: "new@example.com" });
    expect(res.json().data.customer.email).toBe("new@example.com");
    const portal = await portalAs(token);
    expect((await portal("GET", "")).statusCode).toBe(200);
    // Customer notes never reach the portal.
    await oz.call("PATCH", `/customers/${customer.id}`, { ...AMAKA, first_name: "Adaeze", email: "new@example.com" });
    expect((await portal("GET", "")).body).not.toContain("PRIVATE CUSTOMER NOTE");
  });
});
