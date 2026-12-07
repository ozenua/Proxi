# Frontend Flow and API Integration Audit

Date: 2026-12-07 (rewritten; supersedes the 2026-12-06 version from the previous agent, which predates Activity and Settings)
Author: same engineer who owns both the backend and frontend in this repository — see the note at the top of `backend-readiness-audit.md`. This is a self-review, not an independent second opinion. Where a claim rests only on this engineer's own browser observation rather than an automated assertion, it is labelled "manual, this session" so the reader can weigh it accordingly.

## Executive status

Settings (§7 of the dev notes) and Activity (§6) — the two areas the stale Dec 6 audit flagged as missing — are both built, and both were exercised live in the browser this session. The full automated suite passes (111/111 integration, 16/16 unit), both app typechecks are clean, and both production builds succeed. One real cross-participant privacy defect was found and fixed during this audit (see below) — it is not an open item.

## 1. Screen inventory (all routes under `apps/web/app`)

| Area | Routes |
|---|---|
| Public/auth | `/`, `/login`, `/signup`, `/signup/details`, `/signup/verify`, `/forgot-password`, `/reset-password`, `/verify-email` (new), `/access` |
| Onboarding | `/setup` (+ `/setup/business`, `/setup/brand`, `/setup/preferences`, `/setup/done`) |
| Creator dashboard | `/overview`, `/orders`, `/orders/new`, `/orders/:id` (sections: overview, garments, designs, production, conversations, adjustments, fittings, payments, collection & delivery, activity — all tabs on one route), `/customers`, `/customers/:id`, `/messages`, `/activity`, `/settings`, `/settings/:section` (new: account, business, preferences, notifications, portal, security) |
| Customer portal | `/portal`, `/portal/order`, `/portal/designs` (+ `/portal/designs/:designId`), `/portal/production`, `/portal/conversations`, `/portal/adjustments` (+ `/new`), `/portal/payments`, `/portal/collection`, `/portal/feedback` |
| Workspace switch | `/workspace` |

## 2. User-flow inventory

**Creator**: signup → verify → workspace setup → create customer → create order (draft → garments → designs → production → pricing → publish) → share link → respond to designs/messages/comments → track production/fittings/payments/fulfillment → review Activity → manage Settings.

**Customer**: open access link → session established → overview → designs (approve/request changes) → production → conversations (messages + contextual comments) → fittings → adjustments → payments → collection/delivery (confirm receipt / report issue) → feedback.

## 3. Interaction audit — verified this session (manual browser)

All of the following were driven live in the built-in browser against the real local Postgres database and the real API on `:4000`, not mocked:

- **Settings, all six sections**, at desktop (1440), tablet (768) and mobile (375): load, edit, validation error (empty required field), save (success toast), discard, the amber "unsaved changes" dot, the "Leave without saving?" dialog (Keep editing / Discard changes).
- **Security**: wrong-password deactivation attempt refused with a field error and the workspace stayed active; session sign-out (the stale "Unknown device" row was revoked and disappeared; "This device" sorts first); the sign-out confirmation dialog.
- **Per-order portal-visibility toggles** (`AccessDrawer.tsx`, new this session): turned Production off for order `PX-000123` → the Production tab and card disappeared from the live customer portal view, and a direct `fetch("/customer-portal/production")` from that portal session returned `404 ORDER_UNAVAILABLE`-style "This part of your order isn't shared yet."; turned it back on and confirmed both came back.
- **Messaging round-trip**: sent a real message from the Creator conversation tab on `PX-000123` ("Audit check: round-trip message"); it appeared immediately, marked "Sent"; reloading the customer portal's Conversations page (preview session) showed the same message with the Messages tab unread badge incremented to 1.
- **Activity**: the portal-sections changes made above appear as "Customer view changed" events, newest first, on the Activity page — confirming the audit-log wiring for the new Settings-adjacent actions.
- **Orders list / Messages inbox / order detail tabs**: all render real data (1 active order, its conversation, its activity) correctly at desktop and mobile widths.
- **Customer portal empty state**: `/portal/designs` for this demo order correctly shows "Nothing shared yet" (the seed order has no shared design files) rather than erroring.

## 4. Interaction audit — relies on automated test evidence (not re-driven in the browser this session)

These flows were built and covered by integration tests in earlier work on this branch; this session did not re-walk them in the browser end-to-end (doing so would substantially duplicate the 111 passing integration tests without new information). Flagging this explicitly rather than claiming fresh manual verification:

- Full order lifecycle: draft → garments → measurements → fabric → production stages → pricing → publish (`order-flow.test.ts`, `workspace.test.ts`).
- Design upload/versioning/approval/change-request (`workspace.test.ts`, `messaging.test.ts`'s design-comment tests).
- Contextual comments on order/garment/design/fitting, both directions, internal-note privacy (`messaging.test.ts`).
- Fittings, adjustments, payments + corrections, fulfillment confirm-receipt/report-issue (`workspace.test.ts`).
- Customer access link lifecycle: validate, revoke, regenerate, expiry (`customer-access.test.ts`).
- Signup/login/password reset/account lockout (`auth.test.ts`).

## 5. API integration matrix

Every frontend data call in `apps/web/lib/api.ts` consumers (`settings.ts`, `workspace.ts`, `portal.ts`) targets a route confirmed to exist in `backend-readiness-audit.md` §2. No orphaned frontend call (a call to a route that doesn't exist) and no backend route found with zero frontend caller were identified during this session's reconciliation of the two codebases, **except**:

- `GET /auth/google` has no frontend entry point (no "Sign in with Google" button) — consistent with it being an unfinished stub on the backend side (see backend audit §5).

## 6. Creator workflow — this session's verification result

VERIFIED (manual, this session, listed in §3) for: Settings (all 6 sections), per-order portal-section overrides, Activity event visibility for those changes, Orders list, Messages inbox + conversation send.
Relies on automated coverage only (§4) for: order creation/garments/designs/production/pricing/publish, fittings/adjustments/payments/fulfillment management.

## 7. Customer workflow — this session's verification result

VERIFIED (manual, this session): portal overview, conversations (receiving a live message), section-hiding when a designer turns a section off, empty-state handling on Designs, responsive rendering at mobile width.
Relies on automated coverage only: design approval/change-request, fitting/adjustment/payment views, receipt confirmation/issue reporting, feedback submission — all covered by `portal.test.ts`, `order-flow.test.ts`, `messaging.test.ts`.

**One defect found and fixed this session** (not merely documented — the fix shipped as part of this audit): a customer could read and post comments attached to a design or fitting context via `GET/POST /customer-portal/comments?context_type=design|fitting` even when the order had that whole section turned off, as long as the individual item itself was customer-visible. Fixed in `apps/api/src/messaging/comments.ts`; regression test added in `messaging.test.ts`; both confirmed passing. See `backend-readiness-audit.md` §2 for the full technical detail.

## 8. Responsive and accessibility findings

**Responsive** — checked this session at 375 (mobile), 768 (tablet) and 1440 (desktop):
- Settings: fixed during this session — a layout gap under card headings on phones, the save bar hiding behind the phone's bottom tab bar, and the Notifications action row (Turn all on/off/Restore defaults) eating a quarter of the phone screen. All three confirmed fixed by re-screenshotting after the CSS change.
- Orders list, Messages inbox, customer portal overview/designs/conversations: render correctly at 375px with no horizontal scroll (confirmed via `document.documentElement.scrollWidth === window.innerWidth`).
- Not re-checked this session at all three breakpoints: the order detail page's Garments/Designs/Production/Fittings/Payments tabs, and the signup/onboarding flow. These were exercised in earlier work on this branch but not re-driven here.

**Accessibility (WCAG 2.2 AA)** — partial, this session:
- Confirmed via `read_page` accessibility-tree output (not just visual inspection) that Settings form fields, switches, and dialogs expose correct roles, labels, and `aria-describedby`/error associations (e.g. every `Switch` has an accessible name even when visually hidden; validation errors are wired to their field via `id`/`errorId`).
- Confirmed keyboard reachability of the Deactivate-account dialog's password field and both action buttons via `Tab` key presses (no mouse) during the wrong-password test in §3.
- **Not done this session**: a full automated WCAG audit (axe or equivalent), color-contrast measurement against the 4.5:1/3:1 thresholds, or a complete keyboard-only pass over every screen. This is a genuine gap — the claim "WCAG 2.2 AA verified" would be an overstatement. What can honestly be said is: no screen inspected this session showed an unlabelled control, a missing landmark, or a keyboard trap.

## 9. Missing frontend functionality

- Google sign-in has no UI (matches the backend stub — §5 above).
- No UI to edit or delete a sent message/comment (matches the stated, accepted product limitation).
- Dark mode / Appearance is shown disabled with an explanatory note — intentional, not a gap.

## 10. Backend dependencies

None outstanding. Every frontend flow this session touched (Settings, per-order portal sections, the customer portal section-gating) has a working, tested backend route. The one dependency the previous (Dec 6) audit was blocked on — a backend audit document — now exists at `docs/audits/backend-readiness-audit.md`.

## 11. Recommended fixes

1. (Done this session) Design/fitting comments section-gating — fixed and tested.
2. (Done this session) Settings mobile layout defects — fixed and re-verified.
3. Add a dedicated accessibility pass (axe-core or manual contrast checks) before considering WCAG 2.2 AA a verified claim rather than an informal "nothing obviously wrong" observation.
4. Add a `customers.test.ts` integration file — customer CRUD currently has only incidental coverage (see backend audit §5).
5. Re-walk the order-detail tabs (Garments/Designs/Production/Fittings/Payments) in the browser at all three breakpoints in a future session — this audit relied on existing automated coverage for that area rather than re-driving it, per the time available.
