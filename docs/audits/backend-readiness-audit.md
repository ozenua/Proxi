# Backend Readiness Audit

Date: 2026-12-07
Author: same engineer who owns both the backend and frontend in this repository (see note below).

## A note on independence

This audit, the frontend flow audit, and the integration handshake document were all produced in a single session by one AI agent acting as both backend and frontend owner. There is no second, independently-reasoning reviewer ("Copilot") in this repository — the brief's handshake format is followed for structure and traceability, but the "agreement between two parties" it describes did not happen between two different reviewers. Treat every "VERIFIED" status below as **self-verified by automated test and direct inspection**, not as independently audited by a separate party. Where a check could plausibly be gamed by the same party that wrote the code (e.g. "does this look right"), it is marked NOT INDEPENDENTLY VERIFIED rather than VERIFIED.

## 1. Source of truth, as of this audit

- Branch: `feature/messaging-comments`, uncommitted working tree (nothing in this audit has been committed).
- Local environment only: Postgres on `localhost:54329` (`proxi_dev`), a separate `TEST_DATABASE_URL` for integration tests, local disk storage for uploads. Staging (Supabase) was never touched.
- Migrations present: `20261202224758_supabase_postgresql_baseline`, `20261203122149_messaging_comments`, `20261206200025_activity_read_state`, `20261206220000_settings`. All four are applied to the local dev database; the test database is synced with `prisma db push` (not migration history) per the project's test setup.
- 24 Prisma models.
- `npm run build` (tsc) and `npx tsc --noEmit -p .` both pass with zero errors.
- `npm test` (integration, real local Postgres): **111/111 passing, 14/14 files**, ~37s.
- `npm run test:unit`: **16/16 passing, 4/4 files** (storage, mailer, environment, database-URL-guard).

## 2. Endpoint inventory

Grouped by module (prefix `/api/v1` on all routes). "Auth" column: `session` = `requireUser` (designer cookie session), `portal` = `requirePortal` (customer HttpOnly portal session, 2h TTL), `none` = unauthenticated.

### Auth (`src/auth/routes.ts`)
| Method | Route | Auth | Purpose | Tests |
|---|---|---|---|---|
| POST | `/auth/signup/start` | none, rate-limited (10/min) | Starts signup, emails a 6-digit code (10 min TTL) | `auth.test.ts` |
| POST | `/auth/signup/verify` | none | Verifies the code, issues a signup ticket | " |
| GET | `/auth/signup/ticket` | ticket cookie | Reads the pending signup | " |
| POST | `/auth/signup/complete` | ticket cookie | Creates user + business, signs in | " |
| POST | `/auth/login` | none, rate-limited | Password login; reactivates a deactivated business and audits `workspace.reactivated` | " |
| POST | `/auth/logout` | session | Clears session cookie, revokes the session row | " |
| GET | `/auth/me` | session | Current user + business view | " |
| POST | `/auth/password/forgot` | none, rate-limited, 59s resend cooldown | Emails a reset link (30 min TTL) | " |
| POST | `/auth/password/reset/check` | none | Validates a reset token before showing the form | " |
| POST | `/auth/password/reset` | none | Resets password, revokes other sessions, sets `passwordChangedAt`, sends `security_alert` | " |
| POST | `/auth/email/confirm` | none | New: confirms a pending email change (24h token), emails old address a `security_alert` | `settings.test.ts` |
| GET | `/auth/google` | none | OAuth entry point (not implemented behind it — see Known limitations) | not tested |

### Settings (`src/settings/routes.ts`) — new this session
| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/settings` | session | Full settings snapshot (account, business, preferences, notifications, portal defaults, security) |
| PUT | `/settings/account` | session | Full name, phone, email (creates a pending-email token + sends verification if email changes) |
| POST | `/settings/account/email/cancel` | session | Cancels a pending email change |
| PUT/GET/DELETE | `/settings/account/photo` | session | Avatar upload (≤2MB, sniffed PNG/JPEG/WebP), serve, remove |
| PUT | `/settings/business` | session | Name, category, description, location, brand colour, 5 contact fields + their `show_*` visibility flags |
| PUT | `/settings/preferences` | session | Currency (display-only), timezone, date/time format, measurement unit, order reference prefix, landing page |
| PUT | `/settings/notifications` | session | Per-event in-app/email prefs; locked rows forced on server-side regardless of body |
| PUT | `/settings/portal` | session | Default welcome message + 6 section-visibility defaults for *new* orders |
| POST | `/settings/password` | session, rate-limited (10/min) | Change password; revokes all other sessions, emails `security_alert` |
| GET | `/settings/sessions` | session | List of the user's sessions with device, current flag, last-active |
| POST | `/settings/sessions/:sessionId/revoke` | session | Revoke one other session (409 on self, 404 on someone else's) |
| POST | `/settings/sessions/revoke-others` | session | Revoke every session but the current one |
| POST | `/settings/deactivate` | session, rate-limited (5/min) | Requires password; sets `deactivatedAt`, revokes every session and portal session on the business, clears cookie |

All 13 covered by `settings.test.ts` (12 `it` blocks covering defaults, email change + taken-email, business visibility in the portal, preferences + reference prefix, notification email/unread interplay, portal defaults + per-order override, password change, sessions, deactivation + reactivation on login, photo upload, device-name parsing).

### Workspace / setup (`src/workspace/routes.ts`)
GET/PUT `/setup`, `/setup/business-profile`, `/setup/brand-identity`, `/setup/preferences`, POST `/setup/finish`, PUT/DELETE/GET `/logo`. All `session`. Covered by `workspace-setup.test.ts` (9 tests).

### Orders — listing & drafts (`src/orders/routes.ts`)
GET `/overview`, GET `/orders`, GET `/customers/lookup`, POST `/orders/drafts`, PUT `/orders/:orderId/draft/customer`, DELETE `/orders/:orderId`. All `session`. Covered by `orders.test.ts` (7 tests, including customer dedup by normalised email/phone and reference-prefix uniqueness).

### Orders — draft flow (`src/orders/flow.ts`)
Draft details/measurements/fabric/production/pricing (PUT), file upload/patch/content/delete, publish, invitation. All `session`. Covered by `order-flow.test.ts` (5 tests: draft→publish→customer link works; validation; measurement-profile versioning; bad input rejected; files stay private to the owning business).

### Orders — workspace (`src/orders/workspace.ts`, ~1400 lines, the largest module)
Order detail/patch/status/archive/restore, garments, measurements + visibility toggle, designs + versions + review/withdraw, production stages + reorder, conversation + messages (rate-limited 30/min), attachments (rate-limited 20/min), comments (rate-limited 30/min), global `/conversations` + `/conversations/unread`, adjustments, fittings, payments + corrections, fulfillment + issue resolution, order activity, customer-access (invitations/resend/regenerate/revoke, rate-limited), `/portal-preview`. All `session`. Exercised across `messaging.test.ts` (13 tests), `customer-access.test.ts` (7), `workspace.test.ts` (14), plus parts of `order-flow.test.ts`.

### Customer access (`src/customer-access/routes.ts`)
POST `/customer-access/validate` (none, rate-limited), GET/POST `/customer-portal/session`, `/session/end` (portal), GET/PUT `/orders/:orderId/portal-sections` (session — the per-order override used by the new AccessDrawer panel), POST `/orders/:orderId/access-link` + `/revoke` (session). Covered by `customer-access.test.ts` and `settings.test.ts` (portal-sections).

### Customer portal (`src/portal/routes.ts`)
Overview, logo, order, designs (+approve/change-request/feedback), comments, production, messages (rate-limited), files (rate-limited), adjustments (+messages/withdraw), payments, fulfillment (+confirm-receipt/report-issue), feedback. All `portal`. Every route runs behind two preHandlers: `requirePortal` and a section-visibility gate (`SECTION_ROUTES`) that 404s `/designs`, `/production`, `/payments`, `/fulfillment` when the order has that section turned off. Covered by `portal.test.ts` (9 tests) plus the messaging/comment contextual tests.

**Gap found and fixed this session:** the section-visibility gate only matched specific URL prefixes; it did not cover `/customer-portal/comments`, so a customer could still read and post comments attached to a design or fitting context even when the order had Designs or Fittings turned off, as long as the individual design/fitting item itself was visible. Fixed in `src/messaging/comments.ts` (`resolveContext` now checks `showDesigns`/`showFittings` for the customer audience before resolving a design/fitting context; `contextLabels` now excludes design/fitting labels entirely from the unscoped thread list when the section is hidden). Regression test added: `messaging.test.ts` → "refuses design and fitting comments once the order stops sharing that section". All 111 integration tests pass with the fix in place.

### Activity (`src/activity/routes.ts`)
GET `/activity` (filterable by category/who/order/customer/date/search, cursor-paginated), GET `/activity/unread`, POST `/activity/:eventId/read`, POST `/activity/read-all`. All `session`. Unread counting excludes events muted in-app per the viewer's notification prefs. Covered by `activity.test.ts` (6 tests).

### Customers (`src/customers/routes.ts`)
GET/POST `/customers`, GET/PATCH `/customers/:customerId`, GET `/customers/:customerId/orders`, POST `/customers/:customerId/archive`. All `session`. Exercised indirectly through `orders.test.ts`; no dedicated customers test file — see Known limitations.

## 3. Cross-cutting backend behaviour, verified by inspection + tests

- **Envelope**: every success response is `{ data, meta: { request_id } }`; every error is `{ error: { code, message, details }, meta: { request_id } }` (`src/lib/http.ts`, `src/app.ts` error handler). Verified by reading the handler and by every integration test asserting on `.json().data` / `.json().error.code`.
- **CSRF / origin check**: a global `onRequest` hook (`src/plugins/origin-check.ts`) rejects any non-safe-method request whose `Origin`/`Referer` doesn't match `WEB_ORIGIN`, before any route runs. Not covered by a dedicated test, but it is on the request path for every mutating route.
- **Rate limiting**: `@fastify/rate-limit` is registered globally with `global: false` (opt-in per route) and used on every unauthenticated or abuse-prone route (login, signup, password reset/change, deactivate, invitation emails, customer message/comment/attachment posting, access-link regeneration). Verified by `auth.test.ts`'s "locks the account after 5 failures" and by direct grep of `config: { rateLimit }` call sites.
- **Cookies**: `httpOnly: true`, `sameSite: "lax"`, secure driven by `COOKIE_SECURE`. Designer session TTL 14 days, portal session TTL 2 hours. Verified in `src/auth/session.ts` / `src/lib/constants.ts`.
- **File limits**: avatars/logos 2MB (PNG/JPEG/WebP, content sniffed not just trusted on extension), order files 10MB (+ PDF). Oversized/wrong-type uploads return `FILE_TOO_LARGE`/`UNSUPPORTED_FILE_TYPE` via the global error handler. Verified by `workspace-setup.test.ts` and `order-flow.test.ts`.
- **Multi-tenant isolation**: every order/customer/garment/etc. lookup is scoped by `businessId` from the session, and "not found" and "someone else's" return the identical 404 (`findOwnedOrder` pattern in `customer-access/routes.ts`, repeated in `orders/workspace.ts`) to avoid ID probing. Verified by `customer-access.test.ts` → "a designer cannot manage another business's order links" and by `messaging.test.ts` → "rejects invalid contexts and other orders' items".
- **Customer-visible data is server-filtered, not client-filtered**: business-only files, internal comments, hidden fittings, private measurements, and internal payment notes are excluded at the query level in `portal/routes.ts` (verified by `messaging.test.ts` → "keeps internal comments, private designs and hidden fittings away from the customer", and by the new section-gate test above).
- **Database-unavailable handling**: the error handler distinguishes Prisma connection errors and returns `503 DATABASE_UNAVAILABLE` with a plain message rather than a 500/stack trace. Verified by reading `src/app.ts`; not exercised by a test (would require simulating a dead connection).
- **Logging**: cookies, authorization headers, and `set-cookie` are redacted in the logger config (`src/app.ts`). No route logs a raw token, password, or file content — verified by grep for `request.log` call sites; none include request bodies.
- **Security headers**: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff` on every response (`onSend` hook in `src/app.ts`).

## 4. Security and data-integrity checks actually run

All of the following were exercised through the existing automated suite (not new manual probing this session, since the existing tests already cover them with real HTTP round-trips against the real local database):

| Check | Result | Evidence |
|---|---|---|
| Cross-workspace order/link access | Refused (404, same shape as "not found") | `customer-access.test.ts` |
| Invalid / expired / revoked customer tokens | Refused with distinct error codes (`INVALID_ACCESS_LINK`, `ACCESS_EXPIRED`, `ACCESS_REVOKED`) | `customer-access.test.ts`, `portal.test.ts` |
| Expired/invalidated sessions after password reset | Other sessions revoked | `auth.test.ts` |
| Private measurements / internal payment notes / internal comments / hidden fittings / business-only designs | Never present in portal responses | `messaging.test.ts`, `portal.test.ts` |
| Design/fitting comments when the *section* (not just the item) is hidden | **Was leaking; fixed and regression-tested this session** | `messaging.test.ts` (new test) |
| Attachment ownership (stealing another order's or another party's pending upload) | Refused (400) | `messaging.test.ts` → "exchanges files on comments and protects internal and other-order files" |
| Deactivated business: portal access, login reactivation | Portal refuses with `ORDER_UNAVAILABLE`; login reactivates and audits it | `settings.test.ts` |
| Session revoke: can't revoke your own current session via the "revoke one" endpoint | 409 | `settings.test.ts` |
| Account lockout after repeated bad passwords | Locks after 5 | `auth.test.ts` |

Not run this session (would need deliberate new test infrastructure, out of scope for a same-session audit): fuzzing of zod schemas beyond what the existing "rejects bad input" tests cover; load/rate-limit exhaustion beyond the single lockout test; a dedicated test file for `customers.test.ts` (customers routes are only exercised indirectly).

## 5. Known limitations (confirmed, not assumed)

- **Google OAuth**: the `GET /auth/google` route exists but nothing behind it was found beyond the stub registration — there is no callback route, no token exchange, no test. Treat Google sign-in as **not implemented**.
- **No dedicated `customers.test.ts`**: customer CRUD (archive, patch) is only exercised as a side effect of order-creation tests. Coverage is real but incidental, not direct.
- **Database-unavailable path** (`503 DATABASE_UNAVAILABLE`) is implemented but not covered by an automated test.
- **Origin-check hook** has no dedicated test asserting a cross-origin POST is actually rejected at the HTTP layer (it's covered implicitly — every integration test sends matching Origin headers — but a negative test doesn't exist).
- Everything flagged "not built" in dev notes §9 as of Dec 6 (email change verification, session list/revoke, deactivation, portal-defaults-for-new-orders-only, landing page / date-time-format preferences) **is now built** — see §2 above and the updated dev notes.
- **Appearance (dark mode)** remains intentionally unsupported; the Preferences UI shows it disabled with an explanatory note. This is a product decision, not a backend gap.

## 6. Missing endpoints / out-of-scope items

- No endpoint for permanent account deletion — intentionally out of scope per dev notes §9 ("account deletion is out of scope until a compliant flow exists"). Deactivation (soft-pause, reversible by login) is implemented instead.
- No Google OAuth callback (see above).
- No endpoint to edit or delete a sent message/comment — this matches the stated known limitation in the brief ("Messages cannot currently be edited or deleted") and is not treated as a blocker here, per the brief's instruction not to add that as a mandatory requirement unless the PRD requires it.

## 7. Frontend integration status (for the endpoints this session touched)

All 13 new Settings endpoints have working frontend callers (`apps/web/app/(dashboard)/settings/**`), verified live in the browser this session (see the frontend audit for screenshots/evidence): save/discard/validation-error/toast cycle on every section, deactivate-with-wrong-password refusal, session sign-out, and the per-order "What the customer sees" panel wired to `GET/PUT /orders/:orderId/portal-sections` in `AccessDrawer.tsx`. The customer portal (`apps/web/app/portal/**`) now reads `overview.sections` and `overview.welcome` and hides nav tabs/cards accordingly — verified live by toggling Production off for the demo order (`PX-000123`) and confirming both the UI and a direct `fetch` to `/customer-portal/production` were refused, then restoring it.

## 8. Conclusion for this document

Backend coverage for every feature area named in the brief's §4 is either VERIFIED (automated test + direct route inspection) or explicitly called out above as a gap. The one real security gap found during this audit (comments on hidden design/fitting sections) was fixed and regression-tested before this document was written, not merely logged for later. See `product-readiness-report.md` for the consolidated per-category status table.
