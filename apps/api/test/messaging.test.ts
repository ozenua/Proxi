import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const key = () => `k_${randomToken(8)}`;

async function designer(email: string, businessName: string) {
  const business = await db.business.create({ data: { name: businessName, setupStatus: "completed" } });
  await db.user.create({ data: { email, firstName: "Oz", lastName: "Designer", passwordHash: await hashPassword("Str0ng-pass!"), emailVerifiedAt: new Date(), businessId: business.id } });
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Str0ng-pass!" }, headers: { origin: ORIGIN } }));
  const call = (method: Method, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header(), ...headers } });
  return { business, call };
}

/** Published order with a shared design (v2), a private design, a garment, a visible and a hidden fitting, and a customer link. */
async function order(businessId: string, reference = "ORD-0001") {
  const customer = await db.customer.create({ data: { businessId, firstName: "Adaeze", lastName: "Okafor", email: `adaeze+${reference}@example.com` } });
  const o = await db.order.create({
    data: {
      businessId,
      customerId: customer.id,
      reference,
      title: "Wedding outfits",
      status: "active",
      publishedAt: new Date(),
      garments: { create: [{ position: 0, name: "Agbada", category: "Traditional wear", type: "Agbada" }] },
      fittings: { create: [{ title: "First fitting", startsAt: new Date(Date.now() + 86_400_000) }, { title: "Studio-only fitting", startsAt: new Date(Date.now() + 2 * 86_400_000), visible: false }] },
    },
    include: { garments: true, fittings: true },
  });
  const shared = await db.orderFile.create({
    data: { orderId: o.id, kind: "image", title: "Front sketch", version: 2, fileName: "a.png", mime: "image/png", size: PNG.length, storageKey: await ctx.storage.put("t", PNG), visibility: "customer", approvalRequested: true, approvalStatus: "awaiting" },
  });
  const privateDesign = await db.orderFile.create({
    data: { orderId: o.id, kind: "image", title: "Internal mood", fileName: "b.png", mime: "image/png", size: PNG.length, storageKey: await ctx.storage.put("t", PNG), visibility: "business" },
  });
  const token = randomToken();
  await db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: o.id, customerId: customer.id } });
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } }));
  const portal = (method: Method, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method, url: `/api/v1/customer-portal${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header(), ...headers } });
  const visibleFitting = o.fittings.find((f) => f.visible)!;
  const hiddenFitting = o.fittings.find((f) => !f.visible)!;
  return { order: o, customer, shared, privateDesign, garment: o.garments[0]!, visibleFitting, hiddenFitting, portal, token };
}

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("order conversation, both ways", () => {
  it("designer sends, customer receives and replies, designer receives; read state follows", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id);

    const sent = (await oz.call("POST", `/orders/${o.id}/messages`, { body: "Your sketch is ready", client_key: key() })).json().data.message;
    expect(sent).toMatchObject({ sender: "designer", body: "Your sketch is ready", reply_to: null });

    // Customer: unread badge, then history (opening marks it read).
    expect((await portal("GET", "")).json().data.badges.conversations).toBe(1);
    const history = (await portal("GET", "/messages")).json().data;
    expect(history.messages.map((m: { body: string }) => m.body)).toEqual(["Your sketch is ready"]);
    expect((await portal("GET", "")).json().data.badges.conversations).toBe(0);

    // The designer sees their message as seen by the customer.
    const designerView = (await oz.call("GET", `/orders/${o.id}/conversation?after=${encodeURIComponent(sent.created_at)}`)).json().data;
    expect(designerView.messages).toEqual([]);
    expect(new Date(designerView.read_state.other_read_at).getTime()).toBeGreaterThanOrEqual(new Date(sent.created_at).getTime());

    // Customer replies to that message; the designer gets it by polling, unread until read.
    const reply = (await portal("POST", "/messages", { body: "Love it!", client_key: key(), reply_to_id: sent.id })).json().data.message;
    expect(reply.reply_to).toMatchObject({ id: sent.id, sender: "designer", body: "Your sketch is ready" });
    const inbox = (await oz.call("GET", "/conversations")).json().data;
    expect(inbox.totals).toMatchObject({ unread_conversations: 1, unread_messages: 1 });
    expect(inbox.conversations[0]).toMatchObject({ order: { id: o.id }, unread_count: 1, last_message: { sender: "customer", body: "Love it!" } });
    const polled = (await oz.call("GET", `/orders/${o.id}/conversation?after=${encodeURIComponent(sent.created_at)}`)).json().data.messages;
    expect(polled.map((m: { body: string }) => m.body)).toEqual(["Love it!"]);
    expect((await oz.call("GET", "/conversations/unread")).json().data.unread_messages).toBe(1); // polling alone doesn't mark read
    await oz.call("POST", `/orders/${o.id}/messages/read`, {});
    expect((await oz.call("GET", "/conversations/unread")).json().data.unread_messages).toBe(0);

    // The designer was emailed (console mail locally) with a link to the conversation.
    expect(ctx.mailer.outbox.find((m) => m.kind === "designer_notification")).toMatchObject({ url: expect.stringContaining(`/orders/${o.id}?section=conversations`) });
  });

  it("pages older messages and never duplicates a retried send", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id);
    for (let i = 0; i < 3; i++) await oz.call("POST", `/orders/${o.id}/messages`, { body: `m${i}`, client_key: key() });
    const k = key();
    const a = (await portal("POST", "/messages", { body: "once", client_key: k })).json().data.message;
    const b = (await portal("POST", "/messages", { body: "once", client_key: k })).json().data.message;
    expect(b.id).toBe(a.id);
    expect(await db.message.count({ where: { orderId: o.id } })).toBe(4);
    const first = (await portal("GET", "/messages?limit=2")).json().data;
    expect(first.has_more).toBe(true);
    const older = (await portal("GET", `/messages?limit=2&before=${encodeURIComponent(first.messages[0].created_at)}`)).json().data;
    expect([...older.messages, ...first.messages].map((m: { body: string }) => m.body)).toEqual(["m0", "m1", "m2", "once"]);
  });

  it("refuses replies to messages from another order", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const a = await order(oz.business.id, "ORD-0001");
    const b = await order(oz.business.id, "ORD-0002");
    const other = (await oz.call("POST", `/orders/${b.order.id}/messages`, { body: "for B", client_key: key() })).json().data.message;
    expect((await a.portal("POST", "/messages", { body: "x", client_key: key(), reply_to_id: other.id })).statusCode).toBe(404);
    expect((await oz.call("POST", `/orders/${a.order.id}/messages`, { body: "x", client_key: key(), reply_to_id: other.id })).statusCode).toBe(404);
  });
});

describe("contextual comments", () => {
  it("customer comments on a design version; designer sees the context and replies; customer sees the reply", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, shared, portal } = await order(oz.business.id);
    const c = (await portal("POST", "/comments", { context_type: "design", context_id: shared.id, version: 1, body: "Sleeves on v1 were better", client_key: key() })).json().data.comment;
    expect(c).toMatchObject({ context: { type: "design", id: shared.id, version: 1, label: "Front sketch v1" }, author: { type: "customer", is_me: true }, visibility: "customer" });

    // It does not leak into the general conversation.
    expect((await oz.call("GET", `/orders/${o.id}/conversation`)).json().data.messages).toEqual([]);

    const forDesigner = (await oz.call("GET", `/orders/${o.id}/comments?context_type=design&context_id=${shared.id}&version=1`)).json().data.comments;
    expect(forDesigner).toHaveLength(1);
    expect(forDesigner[0]).toMatchObject({ awaiting_reply: true, author: { type: "customer", is_me: false } });
    const overview = (await oz.call("GET", `/orders/${o.id}/overview`)).json().data;
    expect(overview.pending_actions.find((p: { type: string }) => p.type === "comment")).toMatchObject({ section: "designs", item: shared.id });
    expect((await oz.call("GET", "/conversations")).json().data.totals.comments_awaiting_reply).toBe(1);

    const reply = (await oz.call("POST", `/orders/${o.id}/comments`, { parent_id: c.id, body: "I'll bring them back in v3", client_key: key() })).json().data.comment;
    expect(reply.replies).toHaveLength(1);
    expect(reply.context).toMatchObject({ type: "design", version: 1 });
    expect(ctx.mailer.outbox.at(-1)).toMatchObject({ kind: "customer_update", summary: "replied to a comment on “Front sketch v1”" });

    const forCustomer = (await portal("GET", `/comments?context_type=design&context_id=${shared.id}&version=1`)).json().data.comments;
    expect(forCustomer[0].replies[0]).toMatchObject({ body: "I'll bring them back in v3", author: { type: "designer", is_me: false } });
    expect(forCustomer[0].awaiting_reply).toBe(true); // from the customer's side, the designer spoke last
    // Version 2's thread is separate.
    expect((await portal("GET", `/comments?context_type=design&context_id=${shared.id}&version=2`)).json().data.comments).toEqual([]);
  });

  it("supports order, garment and fitting contexts on both sides", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, garment, visibleFitting, portal } = await order(oz.business.id);
    await portal("POST", "/comments", { context_type: "order", body: "Can we move the date?", client_key: key() });
    await oz.call("POST", `/orders/${o.id}/comments`, { context_type: "garment", context_id: garment.id, body: "Agbada lining arrives Friday", client_key: key() });
    await portal("POST", "/comments", { context_type: "fitting", context_id: visibleFitting.id, body: "I'll be 10 minutes late", client_key: key() });
    const all = (await portal("GET", "/comments")).json().data.comments;
    expect(all.map((t: { context: { type: string; label: string } }) => `${t.context.type}:${t.context.label}`)).toEqual(["order:the order", "garment:Agbada", "fitting:First fitting"]);
    const garmentThreads = (await oz.call("GET", `/orders/${o.id}/comments?context_type=garment&context_id=${garment.id}`)).json().data.comments;
    expect(garmentThreads[0]).toMatchObject({ body: "Agbada lining arrives Friday", author: { type: "designer", is_me: true } });
  });

  it("keeps internal comments, private designs and hidden fittings away from the customer", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, shared, privateDesign, hiddenFitting, portal } = await order(oz.business.id);
    const internal = (await oz.call("POST", `/orders/${o.id}/comments`, { context_type: "design", context_id: shared.id, body: "SECRET margin note", visibility: "internal", client_key: key() })).json().data.comment;
    await oz.call("POST", `/orders/${o.id}/comments`, { context_type: "design", context_id: privateDesign.id, body: "SECRET private design thread", client_key: key() });
    await oz.call("POST", `/orders/${o.id}/comments`, { context_type: "fitting", context_id: hiddenFitting.id, body: "SECRET hidden fitting", client_key: key() });
    // An internal reply on a shared thread stays internal only if its thread is internal: a reply inherits the thread.
    const pub = (await oz.call("POST", `/orders/${o.id}/comments`, { context_type: "design", context_id: shared.id, body: "Shared note", client_key: key() })).json().data.comment;
    const replyTry = (await oz.call("POST", `/orders/${o.id}/comments`, { parent_id: pub.id, body: "visible reply", visibility: "internal", client_key: key() })).json().data.comment;
    expect(replyTry.replies[0].visibility).toBe("customer");

    const raw = (await portal("GET", "/comments")).body;
    expect(raw).not.toContain("SECRET");
    expect((await portal("GET", `/comments?context_type=design&context_id=${privateDesign.id}`)).statusCode).toBe(404);
    expect((await portal("GET", `/comments?context_type=fitting&context_id=${hiddenFitting.id}`)).statusCode).toBe(404);
    expect((await portal("POST", "/comments", { context_type: "design", context_id: privateDesign.id, body: "x", client_key: key() })).statusCode).toBe(404);
    // Can't reply to an internal thread, and can't make its own comment internal.
    expect((await portal("POST", "/comments", { parent_id: internal.id, body: "x", client_key: key() })).statusCode).toBe(404);
    const mine = (await portal("POST", "/comments", { context_type: "order", body: "hello", visibility: "internal", client_key: key() })).json().data.comment;
    expect(mine.visibility).toBe("customer");
    // Designer sees everything.
    expect((await oz.call("GET", `/orders/${o.id}/comments`)).body).toContain("SECRET margin note");

    // Making a design private later hides its existing threads from the customer.
    await db.orderFile.update({ where: { id: shared.id }, data: { visibility: "business" } });
    expect((await portal("GET", "/comments")).json().data.comments.map((t: { context: { type: string } }) => t.context.type)).toEqual(["order"]);
  });

  it("rejects invalid contexts and other orders' items", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const a = await order(oz.business.id, "ORD-0001");
    const b = await order(oz.business.id, "ORD-0002");
    expect((await a.portal("POST", "/comments", { context_type: "garment", context_id: b.garment.id, body: "x", client_key: key() })).statusCode).toBe(404);
    expect((await a.portal("POST", "/comments", { context_type: "design", context_id: a.shared.id, version: 3, body: "x", client_key: key() })).statusCode).toBe(404); // version doesn't exist yet
    expect((await a.portal("POST", "/comments", { context_type: "order", context_id: b.order.id, body: "x", client_key: key() })).statusCode).toBe(404);
    expect((await a.portal("POST", "/comments", { body: "no context", client_key: key() })).statusCode).toBe(400);
    expect((await a.portal("POST", "/comments", { context_type: "order", body: "", client_key: key() })).statusCode).toBe(400);
    const bThread = (await b.portal("POST", "/comments", { context_type: "order", body: "B", client_key: key() })).json().data.comment;
    expect((await a.portal("POST", "/comments", { parent_id: bThread.id, body: "x", client_key: key() })).statusCode).toBe(404);
    expect((await oz.call("POST", `/orders/${a.order.id}/comments`, { parent_id: bThread.id, body: "x", client_key: key() })).statusCode).toBe(404);
    // Duplicate submit returns the same comment.
    const k = key();
    const c1 = (await a.portal("POST", "/comments", { context_type: "order", body: "dup", client_key: k })).json().data.comment;
    const c2 = (await a.portal("POST", "/comments", { context_type: "order", body: "dup", client_key: k })).json().data.comment;
    expect(c2.id).toBe(c1.id);
    expect(await db.comment.count({ where: { orderId: a.order.id, body: "dup" } })).toBe(1);
  });

  it("refuses design and fitting comments once the order stops sharing that section", async () => {
    const oz = await designer("oz@atelier.test", "Oz Atelier");
    const o = await order(oz.business.id);

    await oz.call("PUT", `/orders/${o.order.id}/portal-sections`, { production: true, designs: false, fittings: false, payments: true, collection: true, measurements: false });

    expect((await o.portal("GET", `/comments?context_type=design&context_id=${o.shared.id}&version=1`)).statusCode).toBe(404);
    expect((await o.portal("POST", "/comments", { context_type: "design", context_id: o.shared.id, version: 1, body: "x", client_key: key() })).statusCode).toBe(404);
    expect((await o.portal("GET", `/comments?context_type=fitting&context_id=${o.visibleFitting.id}`)).statusCode).toBe(404);
    expect((await o.portal("POST", "/comments", { context_type: "fitting", context_id: o.visibleFitting.id, body: "x", client_key: key() })).statusCode).toBe(404);

    // Designer-side threads on the same contexts still have a design/fitting label returned under contexts — hidden only from the customer.
    await oz.call("POST", `/orders/${o.order.id}/comments`, { context_type: "garment", context_id: o.garment.id, body: "still visible", client_key: key() });
    const ownThread = (await o.portal("GET", "/comments")).json().data.comments;
    expect(ownThread.every((t: { context: { type: string } }) => t.context.type !== "design" && t.context.type !== "fitting")).toBe(true);
  });

  it("the old design-feedback endpoint now records a design comment", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { shared, portal } = await order(oz.business.id);
    const res = await portal("POST", `/designs/${shared.id}/feedback`, { version: 2, body: "Love the lace" });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.design.responses).toEqual([]);
    const threads = (await portal("GET", `/comments?context_type=design&context_id=${shared.id}&version=2`)).json().data.comments;
    expect(threads[0]).toMatchObject({ body: "Love the lace", author: { type: "customer" } });
  });
});

describe("attachments on messages and comments", () => {
  async function uploadAsCustomer(portal: Awaited<ReturnType<typeof order>>["portal"]) {
    return (await portal("POST", "/files", PNG, { "content-type": "image/png", "x-file-name": "ref.png" })).json().data.attachment;
  }
  async function uploadAsDesigner(call: Awaited<ReturnType<typeof designer>>["call"], orderId: string) {
    return (await call("POST", `/orders/${orderId}/attachments`, PNG, { "content-type": "image/png", "x-file-name": "note.png" })).json().data.attachment;
  }

  it("exchanges files on comments and protects internal and other-order files", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const a = await order(oz.business.id, "ORD-0001");
    const b = await order(oz.business.id, "ORD-0002");

    const ref = await uploadAsCustomer(a.portal);
    const c = (await a.portal("POST", "/comments", { context_type: "garment", context_id: a.garment.id, body: "Like this", attachment_ids: [ref.id], client_key: key() })).json().data.comment;
    expect(c.attachments).toHaveLength(1);
    // The designer can download the customer's file through the order.
    expect((await oz.call("GET", `/orders/${a.order.id}/attachments/${ref.id}`)).statusCode).toBe(200);

    const shared = await uploadAsDesigner(oz.call, a.order.id);
    const secret = await uploadAsDesigner(oz.call, a.order.id);
    const pending = await uploadAsDesigner(oz.call, a.order.id);
    await oz.call("POST", `/orders/${a.order.id}/comments`, { parent_id: c.id, body: "Here's the swatch", attachment_ids: [shared.id], client_key: key() });
    await oz.call("POST", `/orders/${a.order.id}/comments`, { context_type: "garment", context_id: a.garment.id, body: "cost sheet", visibility: "internal", attachment_ids: [secret.id], client_key: key() });

    expect((await a.portal("GET", `/files/${shared.id}`)).statusCode).toBe(200); // on a shared comment
    expect((await a.portal("GET", `/files/${secret.id}`)).statusCode).toBe(404); // on an internal comment
    expect((await a.portal("GET", `/files/${pending.id}`)).statusCode).toBe(404); // not attached to anything yet
    expect((await b.portal("GET", `/files/${ref.id}`)).statusCode).toBe(404); // another order's file

    // A file can't be attached twice, or by the other party.
    expect((await a.portal("POST", "/comments", { context_type: "order", body: "again", attachment_ids: [ref.id], client_key: key() })).statusCode).toBe(400);
    expect((await a.portal("POST", "/comments", { context_type: "order", body: "steal", attachment_ids: [pending.id], client_key: key() })).statusCode).toBe(400);
  });

  it("attaches files to messages from both sides", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id);
    const mine = await uploadAsCustomer(portal);
    const m = (await portal("POST", "/messages", { body: "", attachment_ids: [mine.id], client_key: key() })).json().data.message;
    expect(m.attachments[0]).toMatchObject({ id: mine.id, file_name: "ref.png" });
    const theirs = await uploadAsDesigner(oz.call, o.id);
    await oz.call("POST", `/orders/${o.id}/messages`, { body: "Swatch", attachment_ids: [theirs.id], client_key: key() });
    expect((await portal("GET", `/files/${theirs.id}`)).statusCode).toBe(200);
  });
});

describe("sessions and identity", () => {
  it("a revoked or expired customer session can't read or write", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id);
    await oz.call("POST", `/orders/${o.id}/customer-access/revoke`, {});
    expect((await portal("GET", "/messages")).statusCode).toBe(401);
    expect((await portal("POST", "/comments", { context_type: "order", body: "x", client_key: key() })).statusCode).toBe(401);

    const again = await order(oz.business.id, "ORD-0002");
    await db.customerPortalSession.updateMany({ where: { orderId: again.order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await again.portal("GET", "/comments")).statusCode).toBe(401);
  });

  it("identity comes from the session, never the request", async () => {
    const oz = await designer("oz@studio.co", "Oz Studio");
    const { order: o, portal } = await order(oz.business.id);
    const m = (await portal("POST", "/messages", { body: "hi", client_key: key(), sender: "designer", sender_name: "Oz Studio" })).json().data.message;
    expect(m.sender).toBe("customer");
    const c = (await portal("POST", "/comments", { context_type: "order", body: "hi", client_key: key(), author_type: "designer" })).json().data.comment;
    expect(c.author).toMatchObject({ type: "customer", name: "Adaeze" });
    // A designer of another workspace can't read or write this order's comments.
    const other = await designer("ade@other.co", "Other");
    expect((await other.call("GET", `/orders/${o.id}/comments`)).statusCode).toBe(404);
    expect((await other.call("POST", `/orders/${o.id}/comments`, { context_type: "order", body: "x", client_key: key() })).statusCode).toBe(404);
    expect((await other.call("GET", "/conversations")).json().data.conversations).toEqual([]);
  });
});
