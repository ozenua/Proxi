import { Prisma, type Customer, type Order } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { requireUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { ORDER_STATUS } from "../lib/constants.js";
import { AppError } from "../lib/errors.js";
import { emailField, ok, parse } from "../lib/http.js";
import { phoneField, splitPhone } from "../lib/phone.js";

/** Order creation has 7 steps (ORD-01 … ORD-07); step 1 is the customer. */
export const ORDER_STEPS = ["Customer", "Order details", "Measurements", "Designs & fabric", "Production", "Pricing", "Review & publish"] as const;

const nameField = (what: string) =>
  z
    .string({ error: `Enter the customer’s ${what}.` })
    .trim()
    .min(1, { error: `Enter the customer’s ${what}.` })
    .max(60, { error: `Keep the ${what} under 60 characters.` });

export const customerInput = z.object({
  first_name: nameField("first name"),
  last_name: nameField("last name"),
  email: z
    .string({ error: "Enter the customer’s email address." })
    .trim()
    .min(1, { error: "Enter the customer’s email address." })
    .pipe(emailField.pipe(z.string().max(254))),
  phone: phoneField("phone number"),
  whatsapp: phoneField("WhatsApp number"),
  notes: z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => v?.trim() || null)
    .pipe(z.string().max(2000, { error: "Keep notes under 2,000 characters." }).nullable()),
});
type CustomerInput = z.infer<typeof customerInput>;

/**
 * Designer dashboard: overview, orders list, and the customer step of order
 * creation (Figma ORD-00 / ORD-01). Everything is scoped to the signed-in
 * designer's business; other businesses' records read as "not found".
 */
export function orderRoutes({ db }: Deps) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));

    app.get("/overview", async (request) => {
      const businessId = request.user!.businessId;
      const [customers, grouped, draft, recent] = await Promise.all([
        db.customer.count({ where: { businessId } }),
        db.order.groupBy({ by: ["status"], where: { businessId }, _count: { _all: true } }),
        db.order.findFirst({ where: { businessId, status: "draft" }, orderBy: { updatedAt: "desc" }, include: { customer: true } }),
        db.order.findMany({
          where: { businessId, status: { not: "draft" } },
          orderBy: { updatedAt: "desc" },
          take: 5,
          include: { customer: true },
        }),
      ]);
      const counts = Object.fromEntries(ORDER_STATUS.map((s) => [s, 0])) as Record<(typeof ORDER_STATUS)[number], number>;
      for (const g of grouped) counts[g.status as keyof typeof counts] = g._count._all;
      return ok(request, {
        customers,
        orders: counts,
        draft: draft ? orderView(draft, draft.customer) : null,
        recent_orders: recent.map((o) => orderView(o, o.customer)),
      });
    });

    app.get("/orders", async (request) => {
      const query = parse(
        z.object({
          status: z.enum(["all", ...ORDER_STATUS]).default("all"),
          q: z.string().trim().max(100).default(""),
          page: z.coerce.number().int().min(1).max(1000).default(1),
        }),
        request.query,
      );
      const PAGE_SIZE = 25;
      const where: Prisma.OrderWhereInput = {
        businessId: request.user!.businessId,
        ...(query.status === "all" ? {} : { status: query.status }),
        ...(query.q
          ? {
              OR: [
                // Case-insensitive on Postgres (SQLite's LIKE already was).
                { reference: { contains: query.q, mode: "insensitive" } },
                { title: { contains: query.q, mode: "insensitive" } },
                { customer: { firstName: { contains: query.q, mode: "insensitive" } } },
                { customer: { lastName: { contains: query.q, mode: "insensitive" } } },
                { customer: { email: { contains: query.q.toLowerCase() } } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        db.order.count({ where }),
        db.order.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (query.page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          include: { customer: true },
        }),
      ]);
      return ok(request, {
        orders: rows.map((o) => orderView(o, o.customer)),
        page: query.page,
        page_size: PAGE_SIZE,
        total,
      });
    });

    /** Duplicate check for the customer step (email is normalised first). */
    app.get("/customers/lookup", async (request) => {
      const { email } = parse(z.object({ email: emailField }), request.query);
      const customer = await db.customer.findFirst({
        where: { businessId: request.user!.businessId, email },
        orderBy: { createdAt: "asc" },
        include: { _count: { select: { orders: { where: { status: { not: "draft" } } } } } },
      });
      return ok(request, { customer: customer ? { ...customerView(customer), order_count: customer._count.orders } : null });
    });

    /**
     * Finish step 1: create (or reuse) the customer and start a draft order.
     * A new customer whose email already exists is refused with
     * CUSTOMER_EXISTS unless the designer chose "Create new instead".
     */
    app.post("/orders/drafts", async (request) => {
      const body = parse(
        z.object({
          customer: customerInput,
          customer_id: z.string().max(64).nullish(),
          allow_duplicate: z.boolean().default(false),
        }),
        request.body,
      );
      const businessId = request.user!.businessId;

      const order = await db.$transaction(async (tx) => {
        const customer = body.customer_id
          ? await updateOwnedCustomer(tx, businessId, body.customer_id, body.customer)
          : await createCustomer(tx, businessId, body.customer, body.allow_duplicate);
        return createDraft(tx, businessId, customer.id);
      });

      await audit(db, {
        eventType: "order.draft_created",
        actorType: "user",
        actorId: request.user!.userId,
        businessId,
        orderId: order.id,
        entityType: "Order",
        entityId: order.id,
      });
      return ok(request, { order: orderView(order, order.customer) });
    });

    /** Edit step 1 of an existing draft (back navigation / resume). */
    app.put("/orders/:orderId/draft/customer", async (request) => {
      const draft = await findDraft(request);
      const body = parse(z.object({ customer: customerInput }), request.body);
      const businessId = request.user!.businessId;
      const order = await db.$transaction(async (tx) => {
        await updateOwnedCustomer(tx, businessId, draft.customerId, body.customer);
        return tx.order.update({
          where: { id: draft.id },
          data: { stepsDone: Math.max(draft.stepsDone, 1) },
          include: { customer: true },
        });
      });
      return ok(request, { order: orderView(order, order.customer), customer: customerView(order.customer) });
    });

    /** Delete a draft. The customer record is kept (ORD-00 notes). */
    app.delete("/orders/:orderId", async (request) => {
      const draft = await findDraft(request);
      await db.order.delete({ where: { id: draft.id } });
      await audit(db, {
        eventType: "order.draft_deleted",
        actorType: "user",
        actorId: request.user!.userId,
        businessId: draft.businessId,
        entityType: "Order",
        entityId: draft.id,
        // The order is gone, so keep enough to describe it in Activity.
        metadata: { order_ref: draft.reference, order_title: draft.title },
      });
      return ok(request, { deleted: true });
    });

    async function findDraft(request: FastifyRequest) {
      const { orderId } = parse(z.object({ orderId: z.string().min(1).max(64) }), request.params);
      const order = await db.order.findFirst({
        where: { id: orderId, businessId: request.user!.businessId },
        include: { customer: true },
      });
      if (!order) throw new AppError("RESOURCE_NOT_FOUND", "Order not found.");
      if (order.status !== "draft") throw new AppError("CONFLICT", "Only draft orders can be changed here.");
      return order;
    }
  };
}

type Tx = Prisma.TransactionClient;

async function createCustomer(tx: Tx, businessId: string, input: CustomerInput, allowDuplicate: boolean) {
  if (!allowDuplicate) {
    const existing = await tx.customer.findFirst({
      where: { businessId, email: input.email },
      orderBy: { createdAt: "asc" },
      include: { _count: { select: { orders: { where: { status: { not: "draft" } } } } } },
    });
    if (existing) {
      throw new AppError("CUSTOMER_EXISTS", "A customer with this email already exists.", {
        customer: { ...customerView(existing), order_count: existing._count.orders },
      });
    }
  }
  return tx.customer.create({ data: { businessId, ...customerData(input) } });
}

async function updateOwnedCustomer(tx: Tx, businessId: string, customerId: string, input: CustomerInput) {
  const { count } = await tx.customer.updateMany({ where: { id: customerId, businessId }, data: customerData(input) });
  if (count === 0) throw new AppError("RESOURCE_NOT_FOUND", "Customer not found.");
  return tx.customer.findUniqueOrThrow({ where: { id: customerId } });
}

export function customerData(input: CustomerInput) {
  return {
    firstName: input.first_name,
    lastName: input.last_name,
    email: input.email,
    phone: input.phone,
    whatsapp: input.whatsapp,
    notes: input.notes,
  };
}

/**
 * Next per-workspace reference with the workspace's prefix (Settings →
 * Workspace preferences): ORD-0001, ORD-0002, … Retries on a race. The new
 * order starts with the workspace's customer-portal defaults.
 */
async function createDraft(tx: Tx, businessId: string, customerId: string) {
  const business = await tx.business.findUniqueOrThrow({ where: { id: businessId } });
  const prefix = `${business.referencePrefix}-`;
  const existing = await tx.order.findMany({ where: { businessId, reference: { startsWith: prefix } }, select: { reference: true } });
  let next = existing.reduce((max, o) => Math.max(max, Number(o.reference.slice(prefix.length)) || 0), 0) + 1;
  for (let attempt = 0; attempt < 5; attempt++, next++) {
    const reference = `${prefix}${String(next).padStart(4, "0")}`;
    try {
      return await tx.order.create({
        data: {
          businessId,
          customerId,
          reference,
          status: "draft",
          stepsDone: 1,
          showProduction: business.portalShowProduction,
          showDesigns: business.portalShowDesigns,
          showFittings: business.portalShowFittings,
          showPayments: business.portalShowPayments,
          showCollection: business.portalShowCollection,
          measurementsVisible: business.portalShowMeasurements,
        },
        include: { customer: true },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  throw new AppError("INTERNAL_ERROR", "Couldn’t create the order. Please try again.");
}

export function customerView(c: Customer) {
  return {
    id: c.id,
    first_name: c.firstName,
    last_name: c.lastName,
    email: c.email,
    phone: splitPhone(c.phone),
    whatsapp: splitPhone(c.whatsapp),
    notes: c.notes,
  };
}

export function orderView(o: Order, c: Customer) {
  return {
    id: o.id,
    reference: o.reference,
    title: o.title,
    status: o.status,
    steps_done: o.stepsDone,
    steps_total: ORDER_STEPS.length,
    next_step: o.status === "draft" ? (ORDER_STEPS[o.stepsDone] ?? null) : null,
    customer: { id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(" "), email: c.email },
    created_at: o.createdAt.toISOString(),
    updated_at: o.updatedAt.toISOString(),
  };
}
