import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/lib/password.js";
import { db, jar, makeApp, ORIGIN, resetDb } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof makeApp>>;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

async function designer(email: string, name: string) {
  const business = await db.business.create({ data: { name, setupStatus: "completed" } });
  await db.user.create({
    data: { email, firstName: "Oz", lastName: "Designer", passwordHash: await hashPassword("Str0ng-pass!"), emailVerifiedAt: new Date(), businessId: business.id },
  });
  const cookies = jar();
  cookies.store(await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Str0ng-pass!" }, headers: { origin: ORIGIN } }));
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { origin: ORIGIN, cookie: cookies.header(), ...headers } });
  return { business, call };
}

const CUSTOMER = { first_name: "Adaeze", last_name: "Okafor", email: "adaeze@example.com", phone: { dial: "+234", number: "8031142290" } };

const DETAILS = {
  title: "Adaeze’s wedding outfits",
  reference: "ord-0001",
  occasion: "Wedding",
  garments: [
    { name: "Groom’s agbada", category: "Traditional wear", type: "Agbada", quantity: 1, price: 45_000_000 },
    { name: "Bride’s iro and buba", category: "Traditional wear", type: "Iro and buba", quantity: 1, price: 38_000_000, description: "Champagne lace" },
  ],
};

async function startDraft(call: Awaited<ReturnType<typeof designer>>["call"]) {
  const res = await call("POST", "/orders/drafts", { customer: CUSTOMER, allow_duplicate: true });
  return res.json().data.order.id as string;
}

beforeEach(async () => {
  await resetDb();
  ctx = await makeApp();
});
afterAll(() => db.$disconnect());

describe("order flow", () => {
  it("goes from draft to published, then the customer link works", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const id = await startDraft(call);

    // Step 2
    const details = await call("PUT", `/orders/${id}/draft/details`, DETAILS);
    expect(details.statusCode).toBe(200);
    const d = details.json().data;
    expect(d).toMatchObject({ reference: "ORD-0001", title: DETAILS.title, steps_done: 2 });
    expect(d.garments).toHaveLength(2);

    // Editing keeps garment ids stable (files stay attached).
    const keepId = d.garments[0].id;
    const edit = await call("PUT", `/orders/${id}/draft/details`, { ...DETAILS, garments: [{ ...DETAILS.garments[0], id: keepId, quantity: 2 }] });
    expect(edit.json().data.garments).toEqual([expect.objectContaining({ id: keepId, quantity: 2 })]);

    // Step 3
    const m = await call("PUT", `/orders/${id}/draft/measurements`, { mode: "now", values: { neck: 38.1, hip: 101.6 }, unit: "in", notes: "Loose arms" });
    expect(m.json().data.measurements.profile).toMatchObject({ version: 1, values: { neck: 38.1 } });

    // Step 4 — files
    const img = await call("POST", `/orders/${id}/files?garment_id=${keepId}`, PNG, { "content-type": "image/png", "x-file-name": "front-sketch.png" });
    expect(img.statusCode).toBe(200);
    const file = img.json().data.file;
    expect(file).toMatchObject({ kind: "image", title: "front-sketch", visibility: "customer", version: 1, garment_id: keepId });
    const doc = await call("POST", `/orders/${id}/files`, PDF, { "content-type": "application/pdf", "x-file-name": "swatches.pdf" });
    expect(doc.json().data.file.kind).toBe("document");

    const patched = await call("PATCH", `/orders/${id}/files/${file.id}`, { title: "Front sketch", approval_requested: true });
    expect(patched.json().data.file).toMatchObject({ title: "Front sketch", approval_requested: true });
    const v2 = await call("PUT", `/orders/${id}/files/${file.id}/content`, PNG, { "content-type": "image/png" });
    expect(v2.json().data.file.version).toBe(2);

    const content = await call("GET", `/orders/${id}/files/${file.id}/content`);
    expect(content.headers["content-type"]).toBe("image/png");

    const fabric = await call("PUT", `/orders/${id}/draft/fabric`, { fabric: { source: "customer", type: "French lace", status: "received" } });
    expect(fabric.json().data.fabric).toMatchObject({ source: "customer", status: "received" });

    // Step 5
    const prod = await call("PUT", `/orders/${id}/draft/production`, {
      production_start: "2026-11-24",
      expected_completion: "2027-01-08",
      stages: [
        { name: "Consultation", status: "completed", completed_at: "2026-11-10" },
        { name: "Fabric sourcing", status: "skipped", visible: false },
        { name: "Cutting", expected_date: "2026-11-28" },
      ],
    });
    expect(prod.json().data.production.stages.map((s: { status: string }) => s.status)).toEqual(["completed", "skipped", "not_started"]);

    // Step 6
    const price = await call("PUT", `/orders/${id}/draft/pricing`, {
      currency: "NGN",
      total: 83_000_000,
      deposit_required: 40_000_000,
      payments: [{ amount: 40_000_000, received_at: "2026-11-17", method: "Bank transfer" }],
    });
    expect(price.json().data.pricing.summary).toMatchObject({ paid: 40_000_000, balance: 43_000_000, status: "partially_paid" });

    // Step 7
    const pub = await call("POST", `/orders/${id}/publish`, { email_link: true, send_approvals: true });
    expect(pub.statusCode).toBe(200);
    const { url, order } = pub.json().data;
    expect(order).toMatchObject({ status: "active", invitation: { status: "sent" }, awaiting_approval: [{ title: "Front sketch", version: 2 }] });
    const mail = ctx.mailer.outbox.find((m) => m.kind === "customer_invitation");
    expect(mail).toMatchObject({ to: "adaeze@example.com", url, approvals: 1 });

    // The customer can open it.
    const token = url.split("#")[1];
    const open = await ctx.app.inject({ method: "POST", url: "/api/v1/customer-access/validate", payload: { token }, headers: { origin: ORIGIN } });
    expect(open.statusCode).toBe(200);

    // Published orders can't be edited through the draft endpoints.
    expect((await call("PUT", `/orders/${id}/draft/details`, DETAILS)).statusCode).toBe(409);

    // Resending the invitation needs this order's real link.
    expect((await call("POST", `/orders/${id}/invitation`, { token: "x".repeat(43) })).statusCode).toBe(409);
    expect((await call("POST", `/orders/${id}/invitation`, { token, message: "Hi Adaeze!" })).statusCode).toBe(200);
  });

  it("validates details and keeps references unique per workspace", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const a = await startDraft(call);
    const b = await startDraft(call);
    await call("PUT", `/orders/${a}/draft/details`, DETAILS);

    const clash = await call("PUT", `/orders/${b}/draft/details`, DETAILS);
    expect(clash.json().error.details.fields).toEqual({ reference: "Another order already uses this reference." });

    const empty = await call("PUT", `/orders/${b}/draft/details`, { ...DETAILS, reference: "ORD-0002", garments: [] });
    expect(empty.json().error.details.fields.garments).toBe("Add at least one garment.");

    const badCategory = await call("PUT", `/orders/${b}/draft/details`, {
      ...DETAILS,
      reference: "ORD-0002",
      garments: [{ name: "Thing", category: "Spacesuits", type: "Custom", quantity: 0 }],
    });
    expect(Object.keys(badCategory.json().error.details.fields).sort()).toEqual(["garments.0.category", "garments.0.quantity"]);
  });

  it("versions measurement profiles and only reuses the customer's own", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const first = await startDraft(call);
    await call("PUT", `/orders/${first}/draft/measurements`, { mode: "now", values: { neck: 38 } });
    // Re-saving the same draft updates its version rather than adding one.
    const again = await call("PUT", `/orders/${first}/draft/measurements`, { mode: "now", values: { neck: 39 } });
    const v1 = again.json().data.measurements.profile;
    expect(v1).toMatchObject({ version: 1, values: { neck: 39 } });

    const customerId = again.json().data.customer.id;
    const second = (await call("POST", "/orders/drafts", { customer: CUSTOMER, customer_id: customerId })).json().data.order.id;
    const reuse = await call("PUT", `/orders/${second}/draft/measurements`, { mode: "existing", profile_id: v1.id });
    expect(reuse.json().data.measurements.profile.id).toBe(v1.id);

    const newer = await call("PUT", `/orders/${second}/draft/measurements`, { mode: "now", values: { neck: 40 } });
    expect(newer.json().data.measurements.profile.version).toBe(2);

    const other = await designer("ade@atelier.co", "Atelier");
    const theirs = await startDraft(other.call);
    const steal = await other.call("PUT", `/orders/${theirs}/draft/measurements`, { mode: "existing", profile_id: v1.id });
    expect(steal.statusCode).toBe(400);

    const none = await call("PUT", `/orders/${second}/draft/measurements`, { mode: "now", values: {} });
    expect(none.statusCode).toBe(400);
  });

  it("rejects bad dates, unconfirmed overpayments and unsafe uploads", async () => {
    const { call } = await designer("oz@ozstudio.co", "Oz Studio");
    const id = await startDraft(call);

    const dates = await call("PUT", `/orders/${id}/draft/production`, { production_start: "2026-12-10", expected_completion: "2026-12-01", stages: [] });
    expect(dates.json().error.details.fields.expected_completion).toBe("Completion can’t be before production starts.");

    const over = { currency: "NGN", total: 83_000_000, payments: [{ amount: 90_000_000, received_at: "2026-11-17", method: "Cash" }] };
    const refused = await call("PUT", `/orders/${id}/draft/pricing`, over);
    expect(refused.json().error).toMatchObject({ code: "OVERPAYMENT_UNCONFIRMED", details: { overpaid_by: 7_000_000 } });
    const confirmed = await call("PUT", `/orders/${id}/draft/pricing`, { ...over, confirm_overpayment: true });
    expect(confirmed.json().data.pricing).toMatchObject({ summary: { status: "overpaid" }, payments: [{ kind: "overpayment" }] });

    const noDate = await call("PUT", `/orders/${id}/draft/pricing`, { currency: "NGN", payments: [{ amount: 100, method: "Cash" }] });
    expect(noDate.json().error.details.fields["payments.0.received_at"]).toBe("Add the date this payment was received.");

    const svg = await call("POST", `/orders/${id}/files`, "<svg onload=alert(1)/>", { "content-type": "image/svg+xml" });
    expect(svg.statusCode).toBe(415);
    const fake = await call("POST", `/orders/${id}/files`, Buffer.from("not really a png"), { "content-type": "image/png" });
    expect(fake.statusCode).toBe(415);

    const unready = await call("POST", `/orders/${id}/publish`, {});
    expect(Object.keys(unready.json().error.details.fields).sort()).toEqual(["details", "garments"]);
  });

  it("keeps files private to the business that owns the order", async () => {
    const oz = await designer("oz@ozstudio.co", "Oz Studio");
    const id = await startDraft(oz.call);
    const file = (await oz.call("POST", `/orders/${id}/files`, PNG, { "content-type": "image/png" })).json().data.file;

    const other = await designer("ade@atelier.co", "Atelier");
    expect((await other.call("GET", `/orders/${id}/files/${file.id}/content`)).statusCode).toBe(404);
    expect((await other.call("DELETE", `/orders/${id}/files/${file.id}`)).statusCode).toBe(404);

    // Business-only files can't request customer approval.
    const hidden = await oz.call("PATCH", `/orders/${id}/files/${file.id}`, { visibility: "business", approval_requested: true });
    expect(hidden.json().data.file).toMatchObject({ visibility: "business", approval_requested: false });

    await oz.call("DELETE", `/orders/${id}/files/${file.id}`);
    expect(ctx.storage.size()).toBe(0);
  });
});
