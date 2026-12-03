/**
 * Local development seed. Creates a demo designer account, one customer order
 * and a fresh customer access link (printed to the console).
 *
 *   Designer login: demo@proxi.test with DEMO_PASSWORD from apps/api/.env
 *
 * Re-running is safe: it reuses the account and rotates the customer link.
 */
import { assertLocalDatabase, databaseLabel } from "../src/lib/database-target.js";
import { createPrismaClient } from "../src/lib/db.js";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";

// Demo data is for the local database only; never seed staging or production.
assertLocalDatabase(process.env.DATABASE_URL);
console.log(`Seeding local database ${databaseLabel(process.env.DATABASE_URL!)}`);
const db = createPrismaClient(process.env.DATABASE_URL!);
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";
const DEMO_EMAIL = "demo@proxi.test";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;

if (!DEMO_PASSWORD) {
  throw new Error("Set DEMO_PASSWORD in apps/api/.env before running the local seed.");
}

async function main() {
  let user = await db.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (!user) {
    const business = await db.business.create({ data: { name: "Demo Atelier" } });
    user = await db.user.create({
      data: {
        email: DEMO_EMAIL,
        firstName: "Demo",
        lastName: "Designer",
        passwordHash: await hashPassword(DEMO_PASSWORD),
        emailVerifiedAt: new Date(),
        businessId: business.id,
      },
    });
  }

  let order = await db.order.findFirst({ where: { businessId: user.businessId, reference: "PX-000123" } });
  if (!order) {
    const customer = await db.customer.create({
      data: { businessId: user.businessId, firstName: "Adaeze", lastName: "Okafor", email: "customer@proxi.test" },
    });
    order = await db.order.create({
      data: { businessId: user.businessId, customerId: customer.id, reference: "PX-000123", title: "Wedding Agbada set" },
    });
  }

  // Portal demo content (only added once): garments, a production timeline,
  // payments, a fitting, collection details and a message from the studio.
  if ((await db.garment.count({ where: { orderId: order.id } })) === 0) {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);
    await db.order.update({
      where: { id: order.id },
      data: {
        occasion: "Wedding",
        publishedAt: order.publishedAt ?? day(-14),
        currency: "NGN",
        totalPrice: 45_000_000,
        depositRequired: 20_000_000,
        productionStart: day(-7),
        expectedCompletion: day(21),
        fulfillmentMethod: "collection",
        fulfillmentAddress: "Demo Atelier, 14 Admiralty Way, Lekki, Lagos",
        fulfillmentInstructions: "Bring your order reference. Allow 15 minutes for a final try-on.",
        garments: {
          create: [
            { position: 0, name: "Groom’s agbada", category: "Traditional wear", type: "Agbada", quantity: 1, price: 30_000_000, description: "Ivory agbada with gold embroidery." },
            { position: 1, name: "Matching cap", category: "Traditional wear", type: "Other", quantity: 1, price: 15_000_000 },
          ],
        },
        stages: {
          create: [
            { position: 0, name: "Consultation", status: "completed", completedAt: day(-14), expectedDate: day(-14) },
            { position: 1, name: "Measurements", status: "completed", completedAt: day(-10), expectedDate: day(-10) },
            { position: 2, name: "Cutting", status: "completed", completedAt: day(-3), expectedDate: day(-4) },
            { position: 3, name: "Sewing and construction", status: "in_progress", expectedDate: day(7), customerUpdate: "The agbada body is assembled; embroidery starts next week." },
            { position: 4, name: "First fitting", status: "not_started", expectedDate: day(10) },
            { position: 5, name: "Finishing and quality check", status: "not_started", expectedDate: day(18) },
            { position: 6, name: "Ready for collection", status: "not_started", expectedDate: day(21) },
          ],
        },
        payments: { create: [{ amount: 20_000_000, receivedAt: day(-14), method: "Bank transfer", reference: "TRF-55102" }] },
        fittings: { create: [{ title: "First fitting", startsAt: day(10), location: "Demo Atelier, 14 Admiralty Way, Lekki", instructions: "Bring the shoes you’ll wear on the day." }] },
        messages: { create: [{ senderType: "designer", senderName: "Demo", body: "Hi Adaeze! Sewing has started — I’ll share photos at the fitting." }] },
      },
    });
  }

  await db.customerAccessToken.updateMany({
    where: { orderId: order.id, status: "active" },
    data: { status: "revoked", revokedAt: new Date() },
  });
  const token = randomToken();
  await db.customerAccessToken.create({
    data: { tokenHash: hashToken(token), orderId: order.id, customerId: order.customerId },
  });

  console.info("\nSeeded.");
  console.info(`  Designer login:   ${DEMO_EMAIL} (password: DEMO_PASSWORD in apps/api/.env)`);
  console.info(`  Order:            ${order.reference} (id ${order.id})`);
  console.info(`  Customer link:    ${WEB_ORIGIN}/access#${token}\n`);
}

main().finally(() => db.$disconnect());
