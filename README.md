# Proxi

Customer relationship and order collaboration platform for fashion designers.
See the PRD for product scope. This repository currently contains the
**authentication slice**:

- **Designer workspace auth** (from Figma "Section 1"): sign up with email
  verification code, account details with password strength, log in with
  lockout, forgot / reset password, log out.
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
cp apps/api/.env.example apps/api/.env        # already done on first scaffold
cp apps/web/.env.example apps/web/.env.local
npm run db:migrate                            # creates apps/api/prisma/dev.db
npm run db:seed                               # demo designer + a customer link
npm run dev                                   # api :4000, web :3000
```

Emails are printed to the API console in development (`[mail:…]`), so the
sign-up code, reset link and customer invitation link appear there.

Seeded designer login: `demo@proxi.test` / `Proxi-demo-2026!`.
The seed also prints a customer link such as `http://localhost:3000/access#…`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run API and web together |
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

Customer access — `/api/v1`

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/customer-access/validate` | Token → `proxi_portal` HttpOnly session (2 h) |
| GET | `/customer-portal/session` | Order-scoped session check |
| POST | `/customer-portal/session/end` | End customer session |
| POST | `/orders/:id/access-link` | Designer: issue/regenerate link (old link + sessions revoked) |
| POST | `/orders/:id/access-link/revoke` | Designer: revoke link + sessions immediately |

Responses use the PRD envelope: `{ data, meta: { request_id } }` or
`{ error: { code, message, details }, meta }`.

## Security notes

- Passwords: scrypt. Session, reset and access tokens: 256-bit random, stored as SHA-256 hashes only.
- Cookies: HttpOnly, SameSite=Lax, Secure when `COOKIE_SECURE=true`. Mutations also require a matching `Origin`.
- Reset and customer links carry the token in the URL **fragment**, which is never sent to servers or in `Referer`; the page strips it from the address bar after reading.
- Rate limits on all credential endpoints; audit events recorded in `ActivityEvent` without raw tokens.

## Decisions still open (PRD §40)

Email provider, production database (schema is Postgres-compatible), customer
link expiry policy (`CUSTOMER_LINK_EXPIRY_DAYS`), and Google OAuth credentials.
