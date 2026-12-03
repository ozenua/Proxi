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
  api/   Fastify + Prisma (Supabase Postgres) — REST under /api/v1
  web/   Next.js (App Router) — proxies /api/* to the API
```

## Local development

Everything runs on your Mac: PostgreSQL, the Fastify API (`:4000`) and the
Next.js web app (`:3000`, which proxies `/api/*` to `API_ORIGIN`). Nothing
local can reach staging or production.

Requires Node 22.23+ (or 24.22+) and PostgreSQL 15+ installed locally
(`brew install postgresql@17`; an existing `postgresql@15`/`@16` also works).
Docker is not needed.

First time:

```bash
npm install
cp apps/api/.env.example apps/api/.env          # then set DEMO_PASSWORD
cp apps/web/.env.example apps/web/.env.local
npm run db:local:start                          # local PostgreSQL on localhost:54329
npm run db:migrate                              # apply migrations to the local proxi_dev
npm run db:seed                                 # demo designer + a customer link
```

Every day:

| Task | Command |
| --- | --- |
| Start the database | `npm run db:local:start` |
| Start API + web | `npm run dev` (Ctrl+C stops both) |
| Stop the database | `npm run db:local:stop` |
| Database status | `npm run db:local:status` |
| Wipe and rebuild local data | `npm run db:local:reset` (recreates the cluster, migrates, seeds) |
| Apply migrations (local) | `npm run db:migrate` |
| Create a new migration | `npm run db:migrate:dev -w @proxi/api` |
| Migration status (local) | `npm run db:status -w @proxi/api` |
| Seed (local) | `npm run db:seed` |
| Unit tests (no database) | `npm run test:unit -w @proxi/api` |
| Integration tests (local `proxi_test`) | `npm test` |

- **Database:** `scripts/local-db.mjs` keeps a cluster in `.local/postgres`
  (git-ignored), listening on `127.0.0.1:54329` only, with two databases:
  `proxi_dev` for the app and `proxi_test` for automated tests.
- **Uploads:** saved under `apps/api/.storage` (`STORAGE_DIR`, git-ignored).
- **Email:** printed to the API console (`[mail:…]`) — sign-up codes, reset
  links and customer links appear there. Nothing is sent, even if a Resend key
  is present, unless `SEND_REAL_EMAIL="true"`.
- **Demo login:** `demo@proxi.test` with `DEMO_PASSWORD` from `apps/api/.env`.
  The seed prints a fresh customer portal link.

## Environments

| | Local (default) | Staging (explicit only) |
| --- | --- | --- |
| Settings file | `apps/api/.env` | `apps/api/.env.staging` (template: `.env.staging.example`) |
| Database | `localhost:54329` | Supabase (session pooler) |
| Used by | `npm run dev`, tests, `db:migrate`, `db:seed` | `db:status:staging`, `db:migrate:staging` |

Safeguards:

- Outside production, the API, seed, migration commands and tests refuse any
  `DATABASE_URL`/`TEST_DATABASE_URL` that isn't on this machine
  (`src/lib/database-target.ts`), so a wrong file can't silently use staging.
- Staging commands need their own env file, `--target staging` (built into the
  scripts) and an explicit `--confirm-staging`:

  ```bash
  npm run db:status:staging -w @proxi/api                        # read-only
  npm run db:migrate:staging -w @proxi/api -- --confirm-staging
  ```

  Seeding and `migrate dev` never run against staging.
- Commands print only `host:port/database`, never credentials.
- Tests also refuse to use the same database as `DATABASE_URL`.

To check isolation yourself:

```bash
DATABASE_URL="postgresql://x:y@db.example.com/postgres" npm run db:migrate
```

It must stop with "points at db.example.com, which is not on this machine".

## Configuration

The API reads `apps/api/.env`; the web app reads `apps/web/.env.local`
(`API_ORIGIN`, default `http://localhost:4000`). Start from the checked-in
`.env.example` files and keep real credentials in local environment files, not
in Git. For deployments, provide the equivalent environment variables through
the hosting provider.

The API connects to Postgres through Prisma; it does not use Supabase Auth or
the Data API. Disable the Data API for the Supabase project unless you also
configure Row Level Security for every exposed table. Hosted environments use
the Supabase session pooler connection (port 5432) with verified TLS (see
Render below).

Integration tests (`npm test`) use `TEST_DATABASE_URL` (locally `proxi_test`):
they run the real API and clear tables between cases. CI starts its own
throwaway Postgres container, so no GitHub secret is needed. Neither an API key
nor a service-role key is needed by this Prisma-based API.

## Render (API)

The Fastify API runs on Render as a Node web service, defined in
`render.yaml`. It can't run as a Cloudflare Worker: Fastify's router
(find-my-way) generates code with `new Function`, which Workers forbid. The
frontend stays on Cloudflare Workers and proxies `/api/*` to the Render URL
(`API_ORIGIN`), so session cookies stay first-party.

- Build: `npm ci --include=dev --workspace=@proxi/api --include-workspace-root && npm run build --workspace=@proxi/api`
- Start: `npm run start --workspace=@proxi/api` (Node 22.23, `PORT` from Render)
- Health: `GET /api/v1/health` (liveness, used by Render) and
  `GET /api/v1/health/ready` (database and storage; `503` names which failed)
- Deploys only after GitHub Actions passes (`autoDeployTrigger: checksPass`).
  Migrations are not run on deploy; apply them deliberately with
  `npm run db:migrate:staging -w @proxi/api -- --confirm-staging`.

In production the server refuses to start without:

- `DATABASE_URL`: the Supabase **session pooler** string, without `?sslmode`.
- `DATABASE_CA_CERT_FILE`: `certs/supabase-root-2021-ca.pem`. The connection
  uses TLS and verifies the certificate and hostname against this public CA.
  Its SHA-256 fingerprint is in the file; compare it with the certificate from
  Supabase → Project Settings → Database → SSL Configuration.
- `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`: an
  R2 API token with Object Read & Write on the bucket only. Render's disk is
  wiped on every deploy, so uploads must go to R2.

Also set `WEB_ORIGIN` to the frontend's HTTPS origin. Email stays disabled
until a sender domain is verified (leave `RESEND_API_KEY`/`MAIL_FROM` unset):
sign-up codes, password resets and invitations can't be sent until then.

## Cloudflare staging

The staging frontend runs on Workers via vinext; the Fastify API runs on
Render (see above). The API Worker configuration below (`apps/api/wrangler.jsonc`,
`src/worker.ts`) is kept for reference but cannot serve requests: Fastify
fails to start on Workers. It used a Hyperdrive binding to a dedicated staging
Supabase project and an R2 bucket named `proxi-test-uploads`. Do not point
Hyperdrive at production data. Its SQL response cache is disabled to preserve
fresh reads for authentication and transactional operations. Set `WEB_ORIGIN`
to the frontend's `workers.dev` URL. Email is optional: without
`RESEND_API_KEY`, the API starts but email-dependent operations cannot send
mail; configure the key as a Worker secret and `MAIL_FROM` as a Worker
variable only after a sender domain is verified in Resend. The frontend build
also needs `API_ORIGIN` set to the API Worker URL. No production domain or DNS
change is required.

The API Worker expects a Hyperdrive configuration ID and the named R2 bucket
in `apps/api/wrangler.jsonc`. Never put the database connection string, the
Resend key, or any database credential in GitHub source or a public frontend
variable.

The API is configured as `proxi-test-api`; the frontend is `proxi-test`.
Connect the API Worker to this repository with the repository root as its
Workers Builds root directory, build command
`npm run build --workspace=@proxi/api`, and deploy command
`npm run deploy:worker --workspace=@proxi/api`. The API deployment script keeps
dashboard-configured variables. Keep API previews disabled while they would
share the staging database; enable them only with an isolated preview database.
The existing GitHub Actions workflow verifies the repository; Cloudflare
Workers Builds is the deployment path, so do not add a competing GitHub deploy
workflow. CI uses a reserved, non-routable API origin only to compile the web
app; the actual API URL belongs in the frontend Worker's Workers Builds
environment.

Before deploying the API, verify `HYPERDRIVE` targets the dedicated staging
database, verify the `proxi-test-uploads` binding, and set `WEB_ORIGIN` as a
Worker variable. Do not configure `MAIL_FROM` or `RESEND_API_KEY` until a
verified sender is available. GitHub Actions runs the integration tests
against its own throwaway Postgres container; never use the staging database
for integration tests. Set `API_ORIGIN` as a
build variable in the frontend Worker's Workers Builds settings, using the API
Worker's real HTTPS origin.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run API and web together (output prefixed `[api]` / `[web]`; Ctrl+C stops both) |
| `npm test` | API integration tests (Vitest; needs a disposable Postgres in `TEST_DATABASE_URL`) |
| `npm run test:unit -w @proxi/api` | Run API tests that do not need a database |
| `npm run typecheck` | Type-check both apps |
| `npm run db:migrate` | Apply committed migrations to the **local** database (see Environments for staging) |
| `npm run db:migrate:dev -w @proxi/api` | Create/apply a migration on the **local** database |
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

Email provider, customer link expiry policy (`CUSTOMER_LINK_EXPIRY_DAYS`),
Google OAuth credentials, and file storage (logos are stored in the database
until object storage is chosen).
