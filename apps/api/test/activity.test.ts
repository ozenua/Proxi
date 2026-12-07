import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Item = { id: string; type: string; category: string; title: string; description: string; read: boolean; actor: { type: string; is_me: boolean }; order: { reference: string | null; state: string } | null; action: { label: string; href: string } | null };
const key = () => `k_${randomToken(8)}`;

async function login(email: string) {
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Str0ng-pass!" }, headers: { origin: ORIGIN } }));
  return (method: Method, url: string, payload?: unknown) => ctx.app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header() } });
}

async function designer(email: string, businessName: string) {
  const business = await db.business.create({ data: { name: businessName, setupStatus: "completed" } });
  await db.user.create({ data: { email, firstName: "Oz", lastName: "Designer", passwordHash: await hashPassword("Str0ng-pass!"), emailVerifiedAt: new Date(), businessId: business.id } });
  return { business, call: await login(email) };
}

async function teammate(businessId: string, email: string) {
  await db.user.create({ data: { email, firstName: "Ada", lastName: "Team", passwordHash: await hashPassword("Str0ng-pass!"), emailVerifiedAt: new Date(), businessId } });
  return login(email);
}

async function order(businessId: string, reference: string, firstName = "Adaeze") {
  const customer = await db.customer.create({ data: { businessId, firstName, lastName: "Okafor", email: `${firstName.toLowerCase()}+${reference}@example.com` } });
  const o = await db.order.create({ data: { businessId, customerId: customer.id, reference, title: "Wedding outfits", status: "active", publishedAt: new Date() } });
  const token = randomToken();
  await db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: o.id, customerId: customer.id } });
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } }));
  const portal = (method: Method, url: string, payload?: unknown) => ctx.app.inject({ method, url: `/api/v1/customer-portal${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header() } });
  return { order: o, customer, portal };
}

const feed = async (call: Awaited<ReturnType<typeof login>>, query = "") => (await call("GET", `/activity${query}`)).json().data as { events: Item[]; has_more: boolean; unread: number; summary: { total: number; customer_interactions: number; order_updates: number } };

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("workspace activity", () => {
  it("lists what happened, newest first, with read state per designer", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id, "ORD-0001");
    await oz.call("POST", `/orders/${o.id}/messages`, { body: "Your sketch is ready", client_key: key() });
    await portal("POST", "/messages", { body: "Love it!", client_key: key() });

    const data = await feed(oz.call);
    const messages = data.events.filter((e) => e.category === "messages");
    expect(messages.map((e) => e.actor.type)).toEqual(["customer", "user"]);
    const [fromCustomer, mine] = messages;
    expect(fromCustomer).toMatchObject({ title: "New message", read: false, order: { reference: "ORD-0001", state: "active" }, action: { label: "Open conversation", href: `/orders/${o.id}?section=conversations` } });
    expect(fromCustomer!.description).toMatch(/^Adaeze Okafor /);
    expect(mine).toMatchObject({ read: true, actor: { is_me: true } }); // your own actions are never unread
    expect(mine!.description).toMatch(/^You /);
    expect(data.unread).toBeGreaterThanOrEqual(1);
    const customerUnread = data.events.filter((e) => !e.read).length;
    expect(data.unread).toBe(customerUnread);

    // Opening an item marks it read for this designer only.
    expect((await oz.call("POST", `/activity/${fromCustomer!.id}/read`, {})).statusCode).toBe(200);
    expect((await feed(oz.call)).events.find((e) => e.id === fromCustomer!.id)!.read).toBe(true);
    const ada = await teammate(oz.business.id, "ada@studio.co");
    const adaView = await feed(ada);
    expect(adaView.events.find((e) => e.id === fromCustomer!.id)!.read).toBe(false);
    expect(adaView.events.find((e) => e.id === mine!.id)!.description).toMatch(/^Oz Designer /);

    // The event itself is untouched.
    expect(await db.activityEvent.findUnique({ where: { id: fromCustomer!.id } })).toMatchObject({ eventType: "message.sent" });
  });

  it("mark all as read clears the count until something new happens", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { portal } = await order(oz.business.id, "ORD-0001");
    await portal("POST", "/messages", { body: "One", client_key: key() });
    await portal("POST", "/messages", { body: "Two", client_key: key() });
    expect((await oz.call("GET", "/activity/unread")).json().data.unread).toBeGreaterThanOrEqual(2);
    expect((await oz.call("POST", "/activity/read-all", {})).json().data.unread).toBe(0);
    expect((await oz.call("GET", "/activity/unread")).json().data.unread).toBe(0);
    expect((await feed(oz.call)).events.every((e) => e.read)).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await portal("POST", "/messages", { body: "Three", client_key: key() });
    expect((await oz.call("GET", "/activity/unread")).json().data.unread).toBe(1);
  });

  it("filters by category, who, order, customer and date, and searches values not keys", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const a = await order(oz.business.id, "ORD-0001", "Adaeze");
    const b = await order(oz.business.id, "ORD-0002", "Bisi");
    await oz.call("POST", `/orders/${a.order.id}/messages`, { body: "Hi Adaeze", client_key: key() });
    await b.portal("POST", "/messages", { body: "Hi from Bisi", client_key: key() });
    await b.portal("POST", "/comments", { context_type: "order", body: "Can we add a cap?", client_key: key() });

    expect((await feed(oz.call, "?category=messages")).events.every((e) => e.category === "messages")).toBe(true);
    expect((await feed(oz.call, "?category=payments")).events).toEqual([]);
    expect((await feed(oz.call, "?who=customer")).events.every((e) => e.actor.type === "customer")).toBe(true);
    expect((await feed(oz.call, "?who=me")).events.every((e) => e.actor.is_me)).toBe(true);
    expect((await feed(oz.call, `?order_id=${a.order.id}`)).events.every((e) => e.order?.reference === "ORD-0001")).toBe(true);
    const bisi = (await feed(oz.call, `?customer_id=${b.customer.id}`)).events;
    expect(bisi.map((e) => e.type).sort()).toEqual(["comment.created", "customer_access.session_started", "message.sent"]);
    expect(bisi.every((e) => e.order?.reference === "ORD-0002")).toBe(true);

    // Search covers order reference, customer name, summaries and titles; combines with other filters.
    expect((await feed(oz.call, "?q=ORD-0002")).events.length).toBe(3);
    // Messages covers both conversation messages and comments.
    expect((await feed(oz.call, "?q=bisi&category=messages")).events.map((e) => e.type).sort()).toEqual(["comment.created", "message.sent"]);
    expect((await feed(oz.call, "?q=comment")).events.map((e) => e.type)).toEqual(["comment.created"]);
    // JSON key names never match.
    expect((await feed(oz.call, "?q=customer_name")).events).toEqual([]);
    expect((await feed(oz.call, "?q=summary")).events).toEqual([]);

    // Date range: nothing tomorrow; summary cards follow the range.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const empty = await feed(oz.call, `?from=${encodeURIComponent(tomorrow)}`);
    expect(empty.events).toEqual([]);
    expect(empty.summary).toEqual({ total: 0, customer_interactions: 0, order_updates: 0 });
    const all = await feed(oz.call);
    expect(all.summary.customer_interactions).toBe(4); // two link opens, a message and a comment
    expect(all.summary.order_updates).toBeGreaterThanOrEqual(1);
  });

  it("keeps items for archived and deleted orders with a fallback", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id, "ORD-0001");
    await portal("POST", "/messages", { body: "Hello", client_key: key() });
    await db.order.update({ where: { id: o.id }, data: { status: "archived", archivedAt: new Date() } });
    const archived = (await feed(oz.call)).events.find((e) => e.type === "message.sent")!;
    expect(archived).toMatchObject({ order: { reference: "ORD-0001", state: "archived" }, action: { label: "View archived order", href: `/orders/${o.id}` } });

    const customer = await db.customer.create({ data: { businessId: oz.business.id, firstName: "Chi", email: "chi@example.com" } });
    const draft = await db.order.create({ data: { businessId: oz.business.id, customerId: customer.id, reference: "ORD-0009", title: "Gele", status: "draft" } });
    expect((await oz.call("DELETE", `/orders/${draft.id}`)).statusCode).toBe(200);
    const deleted = (await feed(oz.call)).events.find((e) => e.type === "order.draft_deleted")!;
    expect(deleted).toMatchObject({ title: "Draft order deleted", order: { reference: "ORD-0009", state: "removed" }, action: null });
  });

  it("leaves out security events and keeps workspaces apart", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const other = await designer("ade@other.co", "Other Studio");
    const { order: o, portal } = await order(oz.business.id, "ORD-0001");
    await portal("POST", "/messages", { body: "Private", client_key: key() });

    const mine = await feed(oz.call);
    expect(mine.events.some((e) => e.type.startsWith("auth.") || e.type.startsWith("customer_access.validate"))).toBe(false);
    expect(await db.activityEvent.count({ where: { businessId: oz.business.id, eventType: "auth.login.succeeded" } })).toBe(1);

    const theirs = await feed(other.call);
    expect(theirs.events.some((e) => e.order?.reference === "ORD-0001")).toBe(false);
    const id = mine.events.find((e) => e.type === "message.sent")!.id;
    expect((await other.call("POST", `/activity/${id}/read`, {})).statusCode).toBe(404);
    expect((await feed(other.call, `?order_id=${o.id}`)).events).toEqual([]);
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/activity", headers: { origin: ORIGIN } })).statusCode).toBe(401);
  });

  it("pages with a cursor", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { portal } = await order(oz.business.id, "ORD-0001");
    for (let i = 0; i < 4; i++) await portal("POST", "/messages", { body: `m${i}`, client_key: key() });
    const first = await feed(oz.call, "?category=messages&limit=3");
    expect(first.has_more).toBe(true);
    const created = (await db.activityEvent.findUnique({ where: { id: first.events[2]!.id } }))!.createdAt.toISOString();
    const next = await feed(oz.call, `?category=messages&limit=3&before=${encodeURIComponent(created)}`);
    expect(next.has_more).toBe(false);
    expect(new Set([...first.events, ...next.events].map((e) => e.id)).size).toBe(4);
  });
});
