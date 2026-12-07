import type { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { cookieOptions, requireUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { AUTH, COOKIES } from "../lib/constants.js";
import { hashToken, randomToken } from "../lib/crypto.js";
import type { Db } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";

/** Orders in these states cannot be opened from a customer link. Drafts are
 * never shared with the customer (ORD-00 interaction notes). */
const BLOCKED_ORDER_STATUSES = new Set(["draft", "archived", "restricted"]);

/** `preview` is a designer's read-only look at the portal: no customer link, no actions. */
export type PortalContext = { sessionId: string; orderId: string; accessTokenId: string | null; preview: boolean };

declare module "fastify" {
  interface FastifyRequest {
    portal?: PortalContext;
  }
}

/**
 * Customer access-link authentication (PRD FE-01 / BE-01).
 *
 * - The raw link token is only ever held by the customer; we store its hash.
 * - A valid token is exchanged for a short-lived, order-scoped session in an
 *   HttpOnly cookie. The order scope comes from the session, never the client.
 * - Revoking/regenerating a link immediately invalidates sessions created from it.
 */
export function customerAccessRoutes({ db, mailer, env }: Deps) {
  return async function (app: FastifyInstance) {
    // ── Customer-facing ─────────────────────────────────────────────────────

    app.post(
      "/customer-access/validate",
      { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const { token } = parse(
          z.object({ token: z.string({ error: "Missing access token." }).min(16).max(256) }),
          request.body,
        );
        const access = await db.customerAccessToken.findUnique({
          where: { tokenHash: hashToken(token) },
          include: { order: { include: { business: { select: { deactivatedAt: true } } } } },
        });

        if (!access) {
          await audit(db, { eventType: "customer_access.validate.invalid", actorType: "anonymous" });
          throw new AppError("INVALID_ACCESS_LINK", "This order link isn’t valid.");
        }
        const auditBase = { actorType: "customer" as const, actorId: access.customerId, orderId: access.orderId, businessId: access.order.businessId };
        if (access.status === "revoked") {
          await audit(db, { ...auditBase, eventType: "customer_access.validate.revoked" });
          throw new AppError("ACCESS_REVOKED", "This order link is no longer available.");
        }
        if (access.expiresAt && access.expiresAt <= new Date()) {
          await audit(db, { ...auditBase, eventType: "customer_access.validate.expired" });
          throw new AppError("ACCESS_EXPIRED", "This order link has expired.");
        }
        if (BLOCKED_ORDER_STATUSES.has(access.order.status)) {
          await audit(db, { ...auditBase, eventType: "customer_access.validate.order_unavailable" });
          throw new AppError("ORDER_UNAVAILABLE", "This order is no longer available online.");
        }
        if (access.order.business.deactivatedAt) {
          await audit(db, { ...auditBase, eventType: "customer_access.validate.workspace_paused" });
          throw new AppError("ORDER_UNAVAILABLE", WORKSPACE_PAUSED);
        }

        const sessionToken = randomToken();
        const expiresAt = new Date(Date.now() + AUTH.PORTAL_SESSION_TTL_MS);
        await db.$transaction([
          db.customerPortalSession.create({
            data: { tokenHash: hashToken(sessionToken), expiresAt, orderId: access.orderId, accessTokenId: access.id },
          }),
          db.customerAccessToken.update({ where: { id: access.id }, data: { lastUsedAt: new Date() } }),
        ]);
        reply.setCookie(COOKIES.PORTAL, sessionToken, cookieOptions(env, AUTH.PORTAL_SESSION_TTL_MS));
        await audit(db, { ...auditBase, eventType: "customer_access.session_started" });

        return ok(request, {
          session: { expires_at: expiresAt.toISOString() },
          order: { reference: access.order.reference },
        });
      },
    );

    /** Minimal authenticated portal read: confirms the session and its order scope. */
    app.get("/customer-portal/session", { preHandler: requirePortal(db) }, async (request) => {
      const order = await db.order.findUniqueOrThrow({
        where: { id: request.portal!.orderId },
        include: { business: { select: { name: true } }, customer: { select: { firstName: true } } },
      });
      const session = await db.customerPortalSession.findUniqueOrThrow({ where: { id: request.portal!.sessionId } });
      return ok(request, {
        order: { reference: order.reference, title: order.title, status: order.status },
        customer: { first_name: order.customer.firstName },
        business: { name: order.business.name },
        session: { expires_at: session.expiresAt.toISOString(), preview: session.preview },
      });
    });

    app.post("/customer-portal/session/end", async (request, reply) => {
      const token = request.cookies[COOKIES.PORTAL];
      if (token) {
        await db.customerPortalSession.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
      }
      reply.clearCookie(COOKIES.PORTAL, cookieOptions(env));
      return ok(request, { ended: true });
    });

    // ── Designer-facing link management ─────────────────────────────────────

    const orderParams = z.object({ orderId: z.string().min(1).max(64) });

    /** What the customer can open on this order's portal. New orders start from Settings → Customer portal. */
    app.get("/orders/:orderId/portal-sections", { preHandler: requireUser(db) }, async (request) => {
      const { orderId } = parse(orderParams, request.params);
      return ok(request, { sections: portalSections(await findOwnedOrder(request, orderId)) });
    });

    app.put("/orders/:orderId/portal-sections", { preHandler: requireUser(db) }, async (request) => {
      const { orderId } = parse(orderParams, request.params);
      const body = parse(
        z.object({ production: z.boolean(), designs: z.boolean(), fittings: z.boolean(), payments: z.boolean(), collection: z.boolean(), measurements: z.boolean() }),
        request.body,
      );
      const order = await findOwnedOrder(request, orderId);
      const updated = await db.order.update({
        where: { id: order.id },
        data: { showProduction: body.production, showDesigns: body.designs, showFittings: body.fittings, showPayments: body.payments, showCollection: body.collection, measurementsVisible: body.measurements },
      });
      await audit(db, { eventType: "order.portal_sections_updated", actorType: "user", actorId: request.user!.userId, businessId: order.businessId, orderId: order.id, entityType: "Order", entityId: order.id, metadata: { summary: "changed what the customer can see" } });
      return ok(request, { sections: portalSections(updated) });
    });

    /** Issue (or regenerate) the order's customer link. Previous links stop working. */
    app.post("/orders/:orderId/access-link", { preHandler: requireUser(db) }, async (request) => {
      const { orderId } = parse(orderParams, request.params);
      const { send_email } = parse(z.object({ send_email: z.boolean().default(false) }), request.body);
      const order = await findOwnedOrder(request, orderId);
      if (order.status === "draft") {
        throw new AppError("CONFLICT", "Publish the order before sharing a customer link.");
      }

      const token = randomToken();
      const expiresAt = env.CUSTOMER_LINK_EXPIRY_DAYS
        ? new Date(Date.now() + env.CUSTOMER_LINK_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
        : null;

      const revoked = await db.$transaction(async (tx) => {
        const revoked = await revokeOrderAccess(tx, order.id);
        await tx.customerAccessToken.create({
          data: { tokenHash: hashToken(token), orderId: order.id, customerId: order.customerId, expiresAt },
        });
        return revoked;
      });

      // Fragment, not path/query: never reaches server logs or Referer headers.
      const url = `${env.WEB_ORIGIN}/access#${token}`;
      if (send_email) {
        await mailer.send({
          kind: "customer_invitation",
          to: order.customer.email,
          url,
          businessName: order.business.name,
          orderReference: order.reference,
        });
      }
      await audit(db, {
        eventType: revoked > 0 ? "customer_access.link_regenerated" : "customer_access.link_created",
        actorType: "user",
        actorId: request.user!.userId,
        businessId: order.businessId,
        orderId: order.id,
        metadata: { emailed: send_email },
      });

      // The raw URL is returned once; it cannot be recovered later.
      return ok(request, { url, expires_at: expiresAt?.toISOString() ?? null, emailed: send_email });
    });

    app.post("/orders/:orderId/access-link/revoke", { preHandler: requireUser(db) }, async (request) => {
      const { orderId } = parse(orderParams, request.params);
      const order = await findOwnedOrder(request, orderId);
      const revoked = await db.$transaction((tx) => revokeOrderAccess(tx, order.id));
      await audit(db, {
        eventType: "customer_access.link_revoked",
        actorType: "user",
        actorId: request.user!.userId,
        businessId: order.businessId,
        orderId: order.id,
      });
      return ok(request, { revoked });
    });

    async function findOwnedOrder(request: FastifyRequest, orderId: string) {
      const order = await db.order.findFirst({
        where: { id: orderId, businessId: request.user!.businessId },
        include: { customer: true, business: true },
      });
      // Same response for "missing" and "someone else's" to avoid ID probing.
      if (!order) throw new AppError("RESOURCE_NOT_FOUND", "Order not found.");
      return order;
    }
  };
}

export async function revokeOrderAccess(db: Prisma.TransactionClient, orderId: string): Promise<number> {
  const now = new Date();
  const { count } = await db.customerAccessToken.updateMany({
    where: { orderId, status: "active" },
    data: { status: "revoked", revokedAt: now },
  });
  await db.customerPortalSession.updateMany({ where: { orderId, revokedAt: null }, data: { revokedAt: now } });
  return count;
}

/**
 * Guards every customer-portal endpoint. Re-checks the originating link and
 * order on each request so revocation and archival take effect immediately.
 */
function portalSections(o: { showProduction: boolean; showDesigns: boolean; showFittings: boolean; showPayments: boolean; showCollection: boolean; measurementsVisible: boolean }) {
  return { production: o.showProduction, designs: o.showDesigns, fittings: o.showFittings, payments: o.showPayments, collection: o.showCollection, measurements: o.measurementsVisible };
}

const WORKSPACE_PAUSED = "This studio has paused its order portal for now.";

export function requirePortal(db: Db) {
  return async (request: FastifyRequest) => {
    const token = request.cookies[COOKIES.PORTAL];
    if (!token) throw new AppError("SESSION_EXPIRED", "Your session has ended. Open your order link again.");

    const session = await db.customerPortalSession.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { accessToken: true, order: { select: { status: true, business: { select: { deactivatedAt: true } } } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new AppError("SESSION_EXPIRED", "Your session has ended. Open your order link again.");
    }
    if (!session.preview) {
      if (!session.accessToken || session.accessToken.status !== "active") {
        throw new AppError("ACCESS_REVOKED", "This order link is no longer available.");
      }
      if (session.accessToken.expiresAt && session.accessToken.expiresAt <= new Date()) {
        throw new AppError("ACCESS_EXPIRED", "This order link has expired.");
      }
      if (BLOCKED_ORDER_STATUSES.has(session.order.status)) {
        throw new AppError("ORDER_UNAVAILABLE", "This order is no longer available online.");
      }
    }
    if (session.order.business.deactivatedAt) throw new AppError("ORDER_UNAVAILABLE", WORKSPACE_PAUSED);
    // A preview can only read: every customer action is refused on the server.
    if (session.preview && request.method !== "GET" && !request.url.endsWith("/session/end")) {
      throw new AppError("PERMISSION_DENIED", "This is a preview. Customer actions are turned off.");
    }
    request.portal = { sessionId: session.id, orderId: session.orderId, accessTokenId: session.accessTokenId, preview: session.preview };
  };
}
