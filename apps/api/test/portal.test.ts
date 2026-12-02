import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** A published order with shared and private data, plus a signed-in customer. */
async function setup() {
  const business = await db.business.create({ data: { name: "Oz Studio", setupStatus: "completed", currency: "NGN", phone: "+234 8031142290" } });
  await db.user.create({ data: { email: "oz@ozstudio.co", firstName: "Oz", lastName: "D", passwordHash: "x", emailVerifiedAt: new Date(), businessId: business.id } });
  const customer = await db.customer.create({ data: { businessId: business.id, firstName: "Adaeze", lastName: "Okafor", email: "adaeze@example.com", notes: "PRIVATE NOTE" } });
  const profile = await db.measurementProfile.create({ data: { customerId: customer.id, version: 1, values: JSON.stringify({ neck: 38 }) } });
  const order = await db.order.create({
    data: {
      businessId: business.id,
      customerId: customer.id,
      reference: "ORD-0001",
      title: "Wedding outfits",
      status: "active",
      publishedAt: new Date(),
      currency: "NGN",
      totalPrice: 83_000_000,
      fabricNotes: "PRIVATE FABRIC NOTE",
      measurementProfileId: profile.id,
      garments: { create: [{ position: 0, name: "Bride’s iro and buba", category: "Traditional wear", type: "Iro and buba", price: 38_000_000 }] },
      stages: {
        create: [
          { position: 0, name: "Consultation", status: "completed", completedAt: new Date() },
          { position: 1, name: "Fabric sourcing", status: "skipped", visible: false },
          { position: 2, name: "Secret QA", status: "not_started", visible: false, note: "PRIVATE STAGE NOTE" },
          { position: 3, name: "Sewing", status: "in_progress", customerUpdate: "Bodice assembled" },
        ],
      },
      payments: { create: [{ amount: 40_000_000, receivedAt: new Date("2026-11-17"), method: "Bank transfer", note: "PRIVATE PAYMENT NOTE", reference: "TRF-1" }] },
    },
    include: { garments: true },
  });
  const shared = await db.orderFile.create({
    data: { orderId: order.id, garmentId: order.garments[0].id, kind: "image", title: "Front sketch", fileName: "a.png", mime: "image/png", size: PNG.length, storageKey: await ctx.storage.put("t", PNG), approvalRequested: true, approvalStatus: "awaiting" },
  });
  const hidden = await db.orderFile.create({
    data: { orderId: order.id, kind: "image", title: "Internal mood", visibility: "business", fileName: "b.png", mime: "image/png", size: PNG.length, storageKey: await ctx.storage.put("t", PNG) },
  });

  const token = randomToken();
  await db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: order.id, customerId: customer.id } });
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } }));
  const call = (method: "GET" | "POST", url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method, url: `/api/v1/customer-portal${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header(), ...headers } });
  return { business, customer, order, shared, hidden, call };
}

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("customer portal", () => {
  it("requires a portal session", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/customer-portal" })).statusCode).toBe(401);
  });

  it("returns only customer-visible data, with server-side progress", async () => {
    const { call } = await setup();
    const res = await call("GET", "");
    const raw = res.body;
    // Private values never leave the server.
    for (const secret of ["PRIVATE NOTE", "PRIVATE FABRIC NOTE", "PRIVATE STAGE NOTE", "PRIVATE PAYMENT NOTE", "Internal mood", "Secret QA"]) expect(raw).not.toContain(secret);
    const data = res.json().data;
    expect(data.order).toMatchObject({ reference: "ORD-0001", status: "awaiting_approval" });
    // Skipped and hidden stages don't count: 1 of 2 visible stages done.
    expect(data.progress).toMatchObject({ percent: 50, completed: 1, total: 2, current: { name: "Sewing" } });
    expect(data.pending_actions[0]).toMatchObject({ type: "design_approval" });
    expect(data.badges.designs).toBe(1);

    const order = (await call("GET", "/order")).json().data;
    expect(order.measurements).toBeNull(); // private by default
    const payments = await call("GET", "/payments");
    expect(payments.body).not.toContain("PRIVATE PAYMENT NOTE");
    expect(payments.json().data.summary).toMatchObject({ paid: 40_000_000, balance: 43_000_000, status: "partially_paid" });
    expect(payments.json().data.payments[0]).toMatchObject({ reference: "TRF-1" });

    const production = (await call("GET", "/production")).json().data;
    expect(production.stages.map((s: { name: string }) => s.name)).toEqual(["Consultation", "Sewing"]);
    expect(production.stages[1].update).toBe("Bodice assembled");
  });

  it("shares measurements only when the designer allows it", async () => {
    const { order, call } = await setup();
    await db.order.update({ where: { id: order.id }, data: { measurementsVisible: true } });
    expect((await call("GET", "/order")).json().data.measurements).toMatchObject({ version: 1, values: { neck: 38 } });
  });

  it("can't reach business-only files or another order's data by id", async () => {
    const { hidden, call } = await setup();
    expect((await call("GET", `/designs/${hidden.id}`)).statusCode).toBe(404);
    expect((await call("GET", `/designs/${hidden.id}/content`)).statusCode).toBe(404);
    expect((await call("POST", `/designs/${hidden.id}/approve`, { version: 1, confirmed: true })).statusCode).toBe(404);

    // A second customer's attachment can't be fetched or attached.
    const other = await db.order.create({ data: { businessId: hidden.orderId ? (await db.order.findUniqueOrThrow({ where: { id: hidden.orderId } })).businessId : "", customerId: (await db.customer.findFirstOrThrow()).id, reference: "ORD-0002", status: "active" } });
    const foreign = await db.attachment.create({ data: { orderId: other.id, uploadedBy: "customer", fileName: "x.png", mime: "image/png", size: 1, storageKey: "k" } });
    expect((await call("GET", `/files/${foreign.id}`)).statusCode).toBe(404);
    const steal = await call("POST", "/messages", { body: "hi", client_key: "key-steal-1", attachment_ids: [foreign.id] });
    expect(steal.statusCode).toBe(400);
  });

  it("approves one exact version, idempotently, and new versions need fresh approval", async () => {
    const { shared, call } = await setup();
    expect((await call("POST", `/designs/${shared.id}/approve`, { version: 2, confirmed: true })).statusCode).toBe(409);
    const first = await call("POST", `/designs/${shared.id}/approve`, { version: 1, confirmed: true });
    expect(first.json().data.design).toMatchObject({ status: "approved", version: 1 });
    const again = await call("POST", `/designs/${shared.id}/approve`, { version: 1, confirmed: true });
    expect(again.statusCode).toBe(200);
    expect(await db.designResponse.count({ where: { kind: "approval" } })).toBe(1);
    expect(ctx.mailer.outbox.some((m) => m.kind === "designer_notification" && m.to === "oz@ozstudio.co")).toBe(true);

    // Designer uploads v2 → status resets; v1's approval stays in history.
    await db.orderFile.update({ where: { id: shared.id }, data: { version: 2, approvalStatus: "awaiting" } });
    const detail = (await call("GET", `/designs/${shared.id}`)).json().data.design;
    expect(detail).toMatchObject({ version: 2, status: "awaiting" });
    expect(detail.responses).toEqual([expect.objectContaining({ kind: "approval", version: 1 })]);
  });

  it("records change requests with attachments, and keeps feedback separate", async () => {
    const { shared, call } = await setup();
    const up = await call("POST", "/files", PNG, { "content-type": "image/png", "x-file-name": "sleeve.png" });
    const attId = up.json().data.attachment.id;
    const res = await call("POST", `/designs/${shared.id}/change-requests`, { version: 1, description: "Softer sleeves", affected_area: "Sleeves", attachment_ids: [attId] });
    expect(res.json().data.design.status).toBe("changes_requested");
    expect(res.json().data.design.responses[0]).toMatchObject({ kind: "change_request", affected_area: "Sleeves", attachments: [expect.objectContaining({ file_name: "sleeve.png" })] });
    // The same upload can't be reused.
    expect((await call("POST", `/designs/${shared.id}/change-requests`, { version: 1, description: "Again", attachment_ids: [attId] })).statusCode).toBe(400);

    const fb = await call("POST", `/designs/${shared.id}/feedback`, { version: 1, body: "Love the lace" });
    expect(fb.json().data.design.status).toBe("changes_requested");
  });

  it("sends messages without duplicates and counts unread designer messages", async () => {
    const { order, call } = await setup();
    await db.message.create({ data: { orderId: order.id, senderType: "designer", senderName: "Oz", body: "Hello!" } });
    expect((await call("GET", "")).json().data.badges.conversations).toBe(1);
    await call("GET", "/messages"); // opening marks as read
    expect((await call("GET", "")).json().data.badges.conversations).toBe(0);

    const a = await call("POST", "/messages", { body: "Is Saturday fine?", client_key: "retry-key-123" });
    const b = await call("POST", "/messages", { body: "Is Saturday fine?", client_key: "retry-key-123" });
    expect(a.json().data.message.id).toBe(b.json().data.message.id);
    expect((await call("POST", "/messages", { body: "  ", client_key: "empty-key-123" })).statusCode).toBe(400);
  });

  it("handles adjustment requests, clarifications and withdrawal rules", async () => {
    const { order, call } = await setup();
    const created = await call("POST", "/adjustments", { garment_id: order.garments[0].id, title: "Shorter sleeves", description: "About 2 cm" });
    const adj = created.json().data.adjustment;
    expect(adj).toMatchObject({ status: "submitted", can_withdraw: true });

    await db.adjustment.update({ where: { id: adj.id }, data: { status: "awaiting_clarification" } });
    const reply = await call("POST", `/adjustments/${adj.id}/messages`, { body: "Both sleeves" });
    expect(reply.json().data.adjustment.status).toBe("under_review");

    await db.adjustment.update({ where: { id: adj.id }, data: { status: "in_progress" } });
    expect((await call("POST", `/adjustments/${adj.id}/withdraw`)).statusCode).toBe(409);

    const bad = await call("POST", "/adjustments", { garment_id: "not-mine", title: "x", description: "y" });
    expect(bad.json().error.details.fields.garment_id).toBeDefined();
  });

  it("confirms receipt once, records issues, then allows a single feedback", async () => {
    const { order, call } = await setup();
    expect((await call("POST", "/fulfillment/confirm-receipt")).statusCode).toBe(409); // not ready yet
    expect((await call("POST", "/feedback", { rating: 5 })).statusCode).toBe(409);

    await db.order.update({ where: { id: order.id }, data: { fulfillmentMethod: "collection", fulfillmentStatus: "ready", fulfillmentAddress: "14 Admiralty Way" } });
    const first = (await call("POST", "/fulfillment/confirm-receipt")).json().data.fulfillment.receipt_confirmed_at;
    const second = (await call("POST", "/fulfillment/confirm-receipt")).json().data.fulfillment.receipt_confirmed_at;
    expect(first).toBe(second);

    const issue = await call("POST", "/fulfillment/report-issue", { description: "One garment missing" });
    expect(issue.json().data.fulfillment).toMatchObject({ open_issue: true });

    const fb = await call("POST", "/feedback", { rating: 5, garment: "very_satisfied", testimonial_consent: true });
    expect(fb.statusCode).toBe(200);
    const saved = await db.feedback.findFirstOrThrow();
    expect(saved).toMatchObject({ rating: 5, testimonialConsent: true, marketingConsent: false });
    expect((await call("POST", "/feedback", { rating: 4 })).statusCode).toBe(409);
  });
});
