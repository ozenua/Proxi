# Proxi

Customer relationship and order collaboration platform for fashion designers.
This repository contains designer authentication, workspace onboarding, a
dashboard and order-creation flow, and customer access links:

- **Designer workspace auth** (from Figma "Section 1"): sign up with email
  verification code, account details with password strength, log in with
  lockout, forgot / reset password, log out.
- **Onboarding — "Complete setup"** (Figma "Section 1"): business profile,
  brand identity (logo upload, colour, portal preview), workspace preferences,
  "Ready to go", and a skip-setup confirmation. Every step is optional.
- **Dashboard & order creation** (Figma ORD-00 … ORD-08): overview, all orders,
  and the full 7-step order flow — customer, order details & garments,
  measurements (versioned profiles, in/cm, plausibility checks), design
  references & fabric (uploads with progress, visibility, approval requests),
  production timeline, pricing & payments, review with a "what the customer
  will see" audit, then publish and share (link + invitation email).
- **Customer access links** (PRD FE-01 / BE-01): hashed, order-scoped,
  revocable invitation links exchanged for a short-lived HttpOnly session.

## Layout

```
apps/
  api/   Fastify + Prisma (SQLite in dev) — REST under /api/v1
  web/   Next.js (App Router) — proxies /api/* to the API
```

## Getting started

Requires Node 20+.

```bash
npm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
npm run db:migrate                            # creates apps/api/prisma/dev.db
npm run db:seed                               # demo designer + a customer link
npm run dev                                   # api :4000 + web :3000, side by side
```

Emails are printed to the API console in development (`[mail:…]`), so the
sign-up code, reset link and customer invitation link appear there.

Seeded designer login: `demo@proxi.test` / `Proxi-demo-2026!`.
The seed also prints a customer link such as `http://localhost:3000/access#…`.

## Configuration

The API reads `apps/api/.env`; the web app reads `apps/web/.env.local`. Start
from the checked-in `.env.example` files and keep real credentials in local
environment files, not in Git. For deployments, provide the equivalent
environment variables through your hosting provider.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run API and web together (output prefixed `[api]` / `[web]`; Ctrl+C stops both) |
| `npm test` | API integration tests (Vitest, separate `test.db`) |
| `npm run typecheck` | Type-check both apps |
| `npm run db:migrate` | Apply Prisma migrations |
| `npm run db:seed` | Seed demo data and print a fresh customer link |

## API (auth slice)

Designer auth — `/api/v1/auth`

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/signup/start` | Send 6-digit code (10 min, 5 attempts, 45 s resend cooldown). `409 EMAIL_TAKEN` if registered |
| POST | `/signup/verify` | Verify code → short-lived sign-up ticket cookie |
| GET | `/signup/ticket` | Is the ticket still valid? |
| POST | `/signup/complete` | Create user + business, start session |
| POST | `/login` | 5 failures → 15 min lock (`423 ACCOUNT_LOCKED`) |
| POST | `/logout` | Revoke current session |
| GET | `/me` | Current user + business |
| POST | `/password/forgot` | Always 200 (no account enumeration) |
| POST | `/password/reset/check` | Is the reset token usable? |
| POST | `/password/reset` | Set password, revoke all sessions, sign in this device |
| GET | `/google` | `501` until an OAuth client is configured |

Onboarding — `/api/v1/workspace` (designer session required)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/setup` | Setup status, per-step completion and saved values |
| PUT | `/setup/business-profile` | Category, description, phone, website (optional) |
| PUT | `/setup/brand-identity` | Display name, brand colour (optional, hex) |
| PUT | `/setup/preferences` | Currency, IANA time zone, date format |
| POST | `/setup/finish` | `{ outcome: "completed" \| "skipped" }` |
| PUT | `/logo` | Raw PNG/JPG/WebP body, ≤ 2 MB; type checked by magic bytes (SVG refused) |
| GET / DELETE | `/logo` | Serve / remove the logo |

After sign-up the designer lands on `/setup`. Until setup is completed or
skipped, `/workspace` redirects there; `GET /auth/me` reports
`business.setup_status`.

Dashboard — `/api/v1` (designer session required; scoped to the designer's business)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/overview` | Customer count, orders by status, latest draft, 5 recent orders |
| GET | `/orders` | `?status=all\|draft\|active\|completed\|archived&q=&page=` (25 per page) |
| GET | `/customers/lookup` | `?email=` — duplicate check (email trimmed + lower-cased) |
| POST | `/orders/drafts` | Step 1: create customer (or reuse `customer_id`) + draft order. `409 CUSTOMER_EXISTS` unless `allow_duplicate` |
| GET | `/orders/:id/draft` | Draft + its customer (resume) |
| PUT | `/orders/:id/draft/customer` | Edit step 1 of a draft |
| DELETE | `/orders/:id` | Drafts only; the customer is kept |

Order flow — `/api/v1/orders/:id` (drafts only unless noted)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/draft` | Everything in the draft, plus the customer's latest measurement profile |
| PUT | `/draft/details` | Name, per-workspace reference (`ORD-0001`, unique per workspace), occasion, garments (ids kept stable) |
| PUT | `/draft/measurements` | `now` (creates/updates a profile version), `existing` (customer's own profile only) or `later` |
| POST | `/files` | Raw PNG/JPG/WebP/PDF ≤ 10 MB, checked by magic bytes; `?garment_id=` |
| PATCH / DELETE | `/files/:fileId` | Title, description, visibility, approval request (customer-visible files only) |
| PUT / GET | `/files/:fileId/content` | Upload a new version (resets approval) / download (any status) |
| PUT | `/draft/fabric` | Optional fabric details, or `null` |
| PUT | `/draft/production` | Key dates (completion can't precede start) and stages |
| PUT | `/draft/pricing` | Total, deposit, payments (minor units). Overpayment needs `confirm_overpayment` |
| POST | `/publish` | Atomic: order + approvals + secure link. Returns the link once; optional email |
| GET | `/published` | Share-page summary (published orders) |
| POST | `/invitation` | Email the link — only if it's this order's active link |

Uploaded files live in `apps/api/.storage` in development (`STORAGE_DIR`);
the storage interface is ready for an object store such as Cloudflare R2.

Drafts never get a customer link: issuing one returns `409`, and an old link
can't open a draft.

Customer access — `/api/v1`

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/customer-access/validate` | Token → `proxi_portal` HttpOnly session (2 h) |
| GET | `/customer-portal/session` | Order-scoped session check |
| POST | `/customer-portal/session/end` | End customer session |
| POST | `/orders/:id/access-link` | Designer: issue/regenerate link (old link + sessions revoked) |
| POST | `/orders/:id/access-link/revoke` | Designer: revoke link + sessions immediately |

Customer portal — `/api/v1/customer-portal` (web: `/portal/*`)

Every route needs the `proxi_portal` session. The order comes from the
session, never from the request. Responses are filtered on the server:
business-only files, designer notes, hidden or skipped stages, unshared
measurements and internal payment notes are never sent. Anything outside the
order returns `404`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/` | Overview: status, progress, pending actions, fittings, activity, nav badges |
| GET | `/order` | Garments, dates; measurements only if the designer shared them |
| GET | `/designs`, `/designs/:id`, `/designs/:id/content` | Shared designs and image bytes |
| POST | `/designs/:id/approve` | `{ version, confirmed: true }`: tied to that version, idempotent, `409` if stale |
| POST | `/designs/:id/change-requests` | `{ version, description, affected_area?, attachment_ids }` |
| POST | `/designs/:id/feedback` | Comment (not an approval) |
| GET | `/production` | Visible stages (overdue flagged), customer updates, fittings |
| GET/POST | `/messages` | Thread (`?before=` paging; opening it marks it read); send needs `client_key` (idempotent) |
| POST | `/files` | Upload first (PNG/JPG/WebP/PDF ≤ 10 MB, `X-File-Name`), then attach by id |
| GET | `/files/:id` | Attachment bytes (this order only) |
| GET/POST | `/adjustments`, GET `/adjustments/:id` | Adjustment requests |
| POST | `/adjustments/:id/messages`, `/adjustments/:id/withdraw` | Reply; withdraw before work starts |
| GET | `/payments` | Totals, breakdown, received payments (read-only) |
| GET | `/fulfillment` | Collection/delivery details and issues |
| POST | `/fulfillment/confirm-receipt`, `/fulfillment/report-issue` | Receipt is idempotent and permanent; an open issue blocks "completed" |
| GET/POST | `/feedback` | Once per order, after receipt; testimonial and marketing consents are separate and opt-in |

Each customer action is written to the audit log. It also emails the
business's users (`designer_notification`), and a failed email never
blocks the action.

Designer order workspace — `/api/v1/orders/:id` (web: `/orders/:id?section=…&item=…`)

Published orders only; drafts stay in the creation flow and archived orders
are read-only. Every child ID (garment, design, stage, fitting, payment,
issue) is looked up through the order in the route, so another order's ID is
a `404`. Customer-visible changes email the customer (`customer_update`) once
they've been invited; internal notes never do.

| Method | Path | Notes |
| --- | --- | --- |
| GET / PATCH | `/orders/:id` | Header (status, totals, access state, section badges). PATCH takes `updated_at` → `409` if stale |
| GET | `/orders/:id/overview` | Summary, garments, production, collaboration, server-sorted pending actions, recent activity |
| POST | `/orders/:id/status`, `/archive`, `/restore` | `active ⇄ completed` (blocked while a delivery problem is open); archive is reversible |
| GET / POST / PATCH | `/orders/:id/garments[/:gid]`, POST `…/:gid/archive` | Garments are archived, never deleted |
| GET / PUT | `/orders/:id/measurements`, POST `…/visibility` | New profile version on save; share read-only with the customer |
| GET / POST / PATCH | `/orders/:id/designs[/:did]` | Uploads start private. Internal and customer notes are separate |
| POST | `/orders/:id/designs/:did/versions` | New immutable version (old bytes kept); never inherits approval |
| POST | `/orders/:id/designs/:did/review`, `/withdraw` | Send the current version for approval / take it back |
| GET / POST / PATCH / DELETE | `/orders/:id/production-stages[/:sid]`, PUT `…/order` | Server-side ordering and progress; only untouched stages can be removed |
| GET / POST | `/orders/:id/conversation`, `/messages`, `/attachments` | `client_key` idempotency; `?before=` paging |
| GET / PATCH | `/orders/:id/adjustments[/:aid]` | Validated status transitions; replies are appended, the request is never edited |
| GET / POST / PATCH | `/orders/:id/fittings[/:fid]` | Internal note separate from customer instructions; garments linked |
| GET / PUT / POST | `/orders/:id/payments`, `/pricing`, `/payments/:pid/corrections` | Idempotent records; corrections and refunds are new linked rows |
| GET / PUT / POST | `/orders/:id/fulfillment`, `…/issues/:iid/resolve` | Address visibility is explicit; receipt stays the customer's |
| GET | `/orders/:id/activity` | Append-only history, labelled internal vs customer-visible |
| GET / POST | `/orders/:id/customer-access`, `…/invitations`, `/resend`, `/regenerate`, `/revoke` | Shows state, never the token (except once after regenerate without email) |
| POST | `/orders/:id/portal-preview` | Read-only portal session: customer-filtered, every action refused |

Customers — `/api/v1/customers` (web: `/customers`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/customers` | `q` (name, email, phone digits), `has_orders`, `recent_order_status`, `archived`, `sort`, `page`, `limit`; all in SQL |
| POST | `/customers` | Same validation as the order flow. Same email or phone → `409 CUSTOMER_EXISTS` with `matches`; `allow_duplicate` to proceed. Never merged |
| GET / PATCH | `/customers/:id` | Profile summary; PATCH takes `updated_at`. Existing order links keep working |
| GET | `/customers/:id/orders` | Paginated order history, newest first |
| POST | `/customers/:id/archive` | `{ archived }`; blocked while the customer has open orders. Orders and history are kept |

Responses use the PRD envelope: `{ data, meta: { request_id } }` or
`{ error: { code, message, details }, meta }`.

## Security notes

- Passwords: scrypt. Session, reset and access tokens: 256-bit random, stored as SHA-256 hashes only.
- Cookies: HttpOnly, SameSite=Lax, Secure when `COOKIE_SECURE=true`. Mutations also require a matching `Origin`.
- Reset and customer links carry the token in the URL **fragment**, which is never sent to servers or in `Referer`; the page strips it from the address bar after reading.
- Rate limits on all credential endpoints; audit events recorded in `ActivityEvent` without raw tokens.

## Decisions still open (PRD §40)

Email provider, production database (schema is Postgres-compatible), customer
link expiry policy (`CUSTOMER_LINK_EXPIRY_DAYS`), Google OAuth credentials, and
file storage (logos are stored in the database until object storage is chosen).
