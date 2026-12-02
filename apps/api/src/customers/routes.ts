import { Prisma, type Customer } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { requireUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { ORDER_STATUS } from "../lib/constants.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";
import { paymentSummary } from "../orders/flow.js";
import { customerData, customerInput, customerView } from "../orders/routes.js";

const SORTS = ["recent", "name", "last_order", "most_orders"] as const;
/** Orders that keep a customer "active": archiving them is blocked (PRD §18.5, decision 7). */
const OPEN_ORDER_STATUSES = ["draft", "active", "restricted"];

/**
 * Customers directory and profiles (Orders & Customers PRD, Part B).
 * Scoped to the signed-in designer's business: other businesses' customers
 * read as "not found" and never appear in search or duplicate checks.
 */
export function customerRoutes({ db }: Deps) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));

    app.get("/customers", async (request) => {
      const q = parse(
        z.object({
          q: z.string().trim().max(100).default(""),
          has_orders: z.enum(["yes", "no"]).optional(),
          recent_order_status: z.enum(ORDER_STATUS).optional(),
          archived: z.enum(["exclude", "only"]).default("exclude"),
          sort: z.enum(SORTS).default("recent"),
          page: z.coerce.number().int().min(1).max(1000).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        }),
        request.query,
      );
      const businessId = request.user!.businessId;

      // Filtering, sorting and paging all happen in the database (PRD §16.4).
      const orderCount = Prisma.sql`(SELECT COUNT(*) FROM "Order" o WHERE o."customerId" = c."id")`;
      const lastOrderAt = Prisma.sql`(SELECT MAX(o."createdAt") FROM "Order" o WHERE o."customerId" = c."id")`;
      const lastStatus = Prisma.sql`(SELECT o."status" FROM "Order" o WHERE o."customerId" = c."id" ORDER BY o."createdAt" DESC LIMIT 1)`;
      const where: Prisma.Sql[] = [Prisma.sql`c."businessId" = ${businessId}`];
      where.push(q.archived === "only" ? Prisma.sql`c."archivedAt" IS NOT NULL` : Prisma.sql`c."archivedAt" IS NULL`);
      if (q.q) {
        const like = `%${q.q.toLowerCase()}%`;
        const digits = q.q.replace(/\D/g, "").replace(/^0+/, "");
        const parts = [
          Prisma.sql`LOWER(c."firstName" || ' ' || COALESCE(c."lastName", '')) LIKE ${like}`,
          Prisma.sql`LOWER(c."email") LIKE ${like}`,
        ];
        // Phone search ignores spaces, dashes and a leading 0 (stored as +234…).
        if (digits.length >= 4) {
          parts.push(Prisma.sql`c."phone" LIKE ${`%${digits}%`}`, Prisma.sql`c."whatsapp" LIKE ${`%${digits}%`}`);
        }
        where.push(Prisma.sql`(${Prisma.join(parts, " OR ")})`);
      }
      if (q.has_orders === "yes") where.push(Prisma.sql`${orderCount} > 0`);
      if (q.has_orders === "no") where.push(Prisma.sql`${orderCount} = 0`);
      if (q.recent_order_status) where.push(Prisma.sql`${lastStatus} = ${q.recent_order_status}`);
      const whereSql = Prisma.join(where, " AND ");
      const orderBy = {
        recent: Prisma.sql`c."createdAt" DESC`,
        name: Prisma.sql`LOWER(c."firstName") ASC, LOWER(COALESCE(c."lastName", '')) ASC`,
        last_order: Prisma.sql`${lastOrderAt} IS NULL, ${lastOrderAt} DESC`,
        most_orders: Prisma.sql`${orderCount} DESC`,
      }[q.sort];

      const [countRows, idRows] = await Promise.all([
        db.$queryRaw<Array<{ n: bigint | number }>>`SELECT COUNT(*) AS n FROM "Customer" c WHERE ${whereSql}`,
        db.$queryRaw<Array<{ id: string }>>`SELECT c."id" AS id FROM "Customer" c WHERE ${whereSql} ORDER BY ${orderBy}, c."id" ASC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`,
      ]);
      const ids = idRows.map((r) => r.id);
      const rows = await db.customer.findMany({
        where: { id: { in: ids }, businessId },
        include: { orders: { orderBy: { createdAt: "desc" }, take: 1 }, _count: { select: { orders: true } } },
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      return ok(request, {
        customers: ids.map((cid) => byId.get(cid)!).filter(Boolean).map((c) => listView(c, c._count.orders, c.orders[0] ?? null)),
        page: q.page,
        page_size: q.limit,
        total: Number(countRows[0]?.n ?? 0),
      });
    });

    /** Same validation as the order flow's customer step. Duplicates by email or phone are advisory. */
    app.post("/customers", async (request) => {
      const body = parse(customerInput.extend({ allow_duplicate: z.boolean().default(false) }), request.body);
      const businessId = request.user!.businessId;
      if (!body.allow_duplicate) {
        const matches = await findDuplicates(businessId, body.email, body.phone);
        if (matches.length) {
          throw new AppError("CUSTOMER_EXISTS", "This looks like a customer you already have.", { matches });
        }
      }
      const c = await db.customer.create({ data: { businessId, ...customerData(body) } });
      await audit(db, { eventType: "customer.created", actorType: "user", actorId: request.user!.userId, businessId, entityType: "Customer", entityId: c.id, metadata: { summary: `added ${c.firstName} as a customer` } });
      return ok(request, { customer: await profileView(c.id) });
    });

    async function owned(request: FastifyRequest) {
      const { customerId } = parse(z.object({ customerId: z.string().min(1).max(64) }), request.params);
      const c = await db.customer.findFirst({ where: { id: customerId, businessId: request.user!.businessId } });
      if (!c) throw new AppError("RESOURCE_NOT_FOUND", "Customer not found.");
      return c;
    }

    app.get("/customers/:customerId", async (request) => {
      const c = await owned(request);
      return ok(request, { customer: await profileView(c.id) });
    });

    /**
     * Updates the shared customer record. Existing order links keep working
     * and keep their scope; new invitations go to the new email.
     */
    app.patch("/customers/:customerId", async (request) => {
      const c = await owned(request);
      const body = parse(customerInput.extend({ updated_at: z.string().optional() }), request.body);
      if (body.updated_at && body.updated_at !== c.updatedAt.toISOString()) {
        throw new AppError("CONFLICT", "This customer was changed since you opened it. Reload to see the latest details.");
      }
      await db.customer.update({ where: { id: c.id }, data: customerData(body) });
      await audit(db, {
        eventType: "customer.updated",
        actorType: "user",
        actorId: request.user!.userId,
        businessId: c.businessId,
        entityType: "Customer",
        entityId: c.id,
        metadata: { summary: `updated ${body.first_name}’s details`, email_changed: body.email !== c.email },
      });
      return ok(request, { customer: await profileView(c.id) });
    });

    app.get("/customers/:customerId/orders", async (request) => {
      const c = await owned(request);
      const q = parse(z.object({ page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) }), request.query);
      const where = { customerId: c.id, businessId: c.businessId };
      const [total, orders] = await Promise.all([
        db.order.count({ where }),
        db.order.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          include: { garments: { where: { archivedAt: null }, select: { name: true, quantity: true } }, payments: true, business: { select: { currency: true } } },
        }),
      ]);
      return ok(request, {
        orders: orders.map((o) => ({
          id: o.id,
          reference: o.reference,
          title: o.title,
          status: o.status,
          steps_done: o.stepsDone,
          created_at: o.createdAt.toISOString(),
          updated_at: o.updatedAt.toISOString(),
          expected_completion: o.expectedCompletion ? o.expectedCompletion.toISOString().slice(0, 10) : null,
          garment_count: o.garments.length,
          garments: o.garments.map((g) => g.name),
          currency: o.currency ?? o.business.currency,
          payments: paymentSummary(o),
        })),
        page: q.page,
        page_size: q.limit,
        total,
      });
    });

    /** Archiving hides the customer from the directory; orders, messages, files and payments are untouched. */
    app.post("/customers/:customerId/archive", async (request) => {
      const c = await owned(request);
      const { archived } = parse(z.object({ archived: z.boolean() }), request.body);
      if (archived && !c.archivedAt) {
        const open = await db.order.count({ where: { customerId: c.id, status: { in: OPEN_ORDER_STATUSES } } });
        if (open) {
          throw new AppError("CONFLICT", `${c.firstName} has ${open} open order${open === 1 ? "" : "s"}. Complete or archive ${open === 1 ? "it" : "them"} first.`, { open_orders: open });
        }
      }
      if (archived !== Boolean(c.archivedAt)) {
        await db.customer.update({ where: { id: c.id }, data: { archivedAt: archived ? new Date() : null } });
        await audit(db, {
          eventType: archived ? "customer.archived" : "customer.restored",
          actorType: "user",
          actorId: request.user!.userId,
          businessId: c.businessId,
          entityType: "Customer",
          entityId: c.id,
          metadata: { summary: `${archived ? "archived" : "restored"} ${c.firstName}` },
        });
      }
      return ok(request, { customer: await profileView(c.id) });
    });

    async function findDuplicates(businessId: string, email: string, phone: string | null, excludeId?: string) {
      const rows = await db.customer.findMany({
        where: { businessId, id: excludeId ? { not: excludeId } : undefined, OR: [{ email }, ...(phone ? [{ phone }] : [])] },
        orderBy: { createdAt: "asc" },
        take: 5,
        include: { _count: { select: { orders: true } } },
      });
      return rows.map((r) => ({ ...customerView(r), order_count: r._count.orders, archived: Boolean(r.archivedAt), matched_on: r.email === email ? "email" : "phone" }));
    }

    async function profileView(customerId: string) {
      const c = await db.customer.findUniqueOrThrow({
        where: { id: customerId },
        include: { orders: { orderBy: { createdAt: "desc" } } },
      });
      const latest = c.orders[0] ?? null;
      const open = c.orders.filter((o) => o.status === "active" || o.status === "draft");
      return {
        ...customerView(c),
        created_at: c.createdAt.toISOString(),
        updated_at: c.updatedAt.toISOString(),
        archived_at: c.archivedAt?.toISOString() ?? null,
        order_count: c.orders.length,
        latest_order: latest ? { id: latest.id, reference: latest.reference, title: latest.title, status: latest.status, created_at: latest.createdAt.toISOString() } : null,
        open_orders: open.slice(0, 5).map((o) => ({ id: o.id, reference: o.reference, title: o.title, status: o.status, steps_done: o.stepsDone, expected_completion: o.expectedCompletion?.toISOString().slice(0, 10) ?? null })),
        open_order_count: open.length,
      };
    }
  };
}

function listView(c: Customer, orderCount: number, latest: { id: string; reference: string; title: string | null; status: string; createdAt: Date } | null) {
  return {
    ...customerView(c),
    created_at: c.createdAt.toISOString(),
    archived_at: c.archivedAt?.toISOString() ?? null,
    order_count: orderCount,
    latest_order: latest ? { id: latest.id, reference: latest.reference, title: latest.title, status: latest.status, created_at: latest.createdAt.toISOString() } : null,
  };
}
