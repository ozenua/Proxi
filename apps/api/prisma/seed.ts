/**
 * Local development seed. Creates a demo designer account, one customer order
 * and a fresh customer access link (printed to the console).
 *
 *   Designer login: demo@proxi.test / Proxi-demo-2026!
 *
 * Re-running is safe: it reuses the account and rotates the customer link.
 */
import { PrismaClient } from "@prisma/client";
import { hashToken, randomToken } from "../src/lib/crypto.js";
import { hashPassword } from "../src/lib/password.js";

const db = new PrismaClient();
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";
const DEMO_EMAIL = "demo@proxi.test";
const DEMO_PASSWORD = "Proxi-demo-2026!";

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

  let order = await db.order.findUnique({ where: { reference: "PX-000123" } });
  if (!order) {
    const customer = await db.customer.create({
      data: { businessId: user.businessId, firstName: "Adaeze", lastName: "Okafor", email: "customer@proxi.test" },
    });
    order = await db.order.create({
      data: { businessId: user.businessId, customerId: customer.id, reference: "PX-000123", title: "Wedding Agbada set" },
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
  console.info(`  Designer login:   ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  console.info(`  Order:            ${order.reference} (id ${order.id})`);
  console.info(`  Customer link:    ${WEB_ORIGIN}/access#${token}\n`);
}

main().finally(() => db.$disconnect());
