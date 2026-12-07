# PROXI — Independent Frontend & User Journey Readiness Audit

Date: 2026-12-07

## Executive status

Overall status: **PARTIAL**

The frontend is substantially implemented and the independent browser audit confirmed real cross-role messaging and contextual comments, real customer-link access, the read-only portal preview, Settings, Activity, Messages, and responsive rendering without horizontal overflow.

The audit is not complete to VERIFIED end-to-end because the required backend handoff `docs/audits/backend-readiness-audit.md` is still absent, and the remaining Creator/Customer workflows were not all exercised in-browser.

## Verification evidence

- `npm run typecheck`: PASSED.
- `npm run test -w @proxi/api`: 111 tests PASSED across 14 test files.
- `npm run build -w @proxi/web`: PASSED. 34 routes generated.
- Local PostgreSQL status: `proxi_dev` and `proxi_test` running on localhost:54329.
- Local API and web health endpoints: HTTP 200.
- Live browser login: PASSED.
- Live Messages browser screen: VERIFIED with real seeded conversation.
- Live Activity browser screen: VERIFIED with real events, filters, summaries and read controls.
- Live Settings browser screen: VERIFIED with real `/settings` data and Account section.
- Live order workspace: VERIFIED with real order, garment, comment, payment, production, fitting and collaboration data.
- Live customer link: VERIFIED using a freshly regenerated local access link.
- Live customer portal overview/order/conversations: VERIFIED.
- Live read-only portal preview: VERIFIED; customer actions are turned off.
- Live designer→customer message: VERIFIED; message persisted and appeared after customer refresh.
- Live customer→designer message: VERIFIED; message persisted, appeared after designer refresh, cleared unread state, and displayed Seen/Sent behavior.
- Live designer→customer order comment: VERIFIED; comment appeared in the real customer portal after refresh.
- Live responsive checks:
  - Creator conversation page: no horizontal overflow at 360, 767, 768, 1023, 1024, 1439, and 1440px.
  - Customer order page: no horizontal overflow at 360, 767, 768, 1023, 1024, 1439, and 1440px.
- No source changes were made for this audit.
- Temporary access-link credentials were used only locally and are not included in this report.

## 1. Screen inventory

| Area | Screens/routes | Status |
|---|---|---|
| Authentication | `/login`, `/signup`, `/signup/verify`, `/signup/details`, `/forgot-password`, `/reset-password`, `/verify-email` | PARTIAL — source/build/API verified; browser login verified |
| Onboarding/setup | `/setup`, `/setup/business`, `/setup/brand`, `/setup/preferences`, `/setup/done` | PARTIAL — setup gate and source/build verified |
| Overview | `/overview` | PARTIAL — route and API exist; not independently browser-tested as a mutation |
| Orders | `/orders`, `/orders/new`, `/orders/[id]` | VERIFIED for real list/detail rendering |
| Order draft flow | details, measurements, designs, production, pricing, review, published | PARTIAL — source/API/build verified; complete browser walkthrough not completed |
| Customers | `/customers`, `/customers/[id]` | PARTIAL — source/API/tests verified; browser mutation walkthrough incomplete |
| Order garments | garment section and detail | PARTIAL — real seeded data rendered; create/edit browser walkthrough incomplete |
| Measurements | measurement section and draft step | PARTIAL |
| Designs | draft/design workspace and customer design pages | NOT TESTED browser end-to-end |
| Production | designer section and customer production page | PARTIAL — real seeded progress rendered |
| Messages inbox | `/messages` | VERIFIED — real conversation and filters rendered |
| Conversation detail | order conversation and portal conversation | VERIFIED — live two-way round trip |
| Contextual comments | order, garment, design, fitting components | PARTIAL — real order-comment round trip verified; other contexts API tested |
| Fittings | designer fitting section, portal fitting overview | PARTIAL — seeded fitting rendered; browser mutation incomplete |
| Adjustments | designer adjustment section and portal adjustment pages | NOT TESTED browser end-to-end |
| Payments | designer and portal payment pages | PARTIAL — seeded totals rendered; browser record/correction incomplete |
| Collection/delivery | designer fulfillment and portal collection pages | PARTIAL — source/API/tests verified |
| Activity | `/activity` and order activity | VERIFIED — real global activity and unread/read behavior rendered |
| Settings | `/settings` and six sections | VERIFIED for account route and real `/settings` data; save behavior partially browser-tested |

Customer portal routes: `/portal`, `/portal/order`, `/portal/designs`, `/portal/designs/[designId]`, `/portal/production`, `/portal/conversations`, `/portal/adjustments`, `/portal/adjustments/[adjustmentId]`, `/portal/adjustments/new`, `/portal/payments`, `/portal/collection`, `/portal/feedback`.

**Total implementation screens/routes: 34 build routes. Major browser-screen coverage: PARTIAL.**

## 2. User-flow coverage

### Creator flows

| Journey | Status | Evidence |
|---|---|---|
| Sign in/session | VERIFIED | Live login and authenticated navigation |
| Logout | PARTIAL | API/UI exists; logout browser mutation not separately exercised |
| Setup | PARTIAL | Setup route verified previously; live account already setup |
| Create customer | PARTIAL | API/UI/tests; browser create not completed |
| Create order | PARTIAL | API/UI/tests; browser create not completed |
| Add garments | PARTIAL | API/UI/tests; seeded garments rendered |
| Upload design/create version | NOT TESTED browser end-to-end |
| Share design | NOT TESTED browser end-to-end |
| Receive approval/revision | NOT TESTED browser end-to-end |
| Update production | PARTIAL | Seeded production rendered; browser mutation incomplete |
| Exchange messages | VERIFIED | Live designer/customer round trip |
| Reply to contextual comments | PARTIAL | Order comment displayed; reply UI source/API covered, browser reply incomplete |
| Schedule fitting | NOT TESTED browser end-to-end |
| Review alteration | NOT TESTED browser end-to-end |
| Record payment | PARTIAL | Seeded payment rendered; browser mutation incomplete |
| Set fulfillment | NOT TESTED browser end-to-end |

### Customer flows

| Journey | Status | Evidence |
|---|---|---|
| Open valid link | VERIFIED | Fresh local access link opened `/portal` |
| Review order and garments | VERIFIED | Live order detail |
| View shared measurements | NOT TESTED — no shared profile in seed |
| View designs | NOT TESTED — no design in seed |
| Approve/request revisions | NOT TESTED — no design in seed |
| Follow production | VERIFIED | Live production progress/fitting data |
| Send message | VERIFIED | Live customer send |
| Reply to designer | PARTIAL | Message reply control rendered; text send round trip passed |
| Add contextual comment | PARTIAL | Received designer comment; customer comment/reply source/API covered |
| Upload reference | NOT TESTED |
| View fittings | VERIFIED | Seeded fitting rendered |
| Submit alteration | NOT TESTED |
| Review payments | PARTIAL | Seeded payment summary exists; browser payment page incomplete |
| Confirm receipt/report issue | NOT TESTED |
| Submit feedback | NOT TESTED |

## 3. Messaging and comments audit

Verified:

- Designer sends a message.
- Customer receives it after refresh.
- Customer sends a reply.
- Designer receives it after refresh.
- Designer message displayed as Seen after customer opened it.
- Designer and customer navigation badges update.
- Designer Messages inbox displays real conversation and unread state.
- Customer and designer reply controls are present.
- Contextual order comments appear in both roles after mutation and refresh.
- Internal designer notes are not shown in customer portal (seeded internal note present in workspace, absent in customer order).
- Polling is implemented at 5–15 seconds.
- Failed/offline outgoing-message UI retains text and offers Retry/Discard.
- Idempotency keys and reply-to payloads are present.

Limitations:

- Message edit/delete remain absent by implementation scope and are not launch requirements in the supplied product context.
- Inbox is limited to the 25 most recent conversations by implementation and UI; verify requirement as optional/current limitation.
- Realtime is polling only.
- Browser offline-mode disconnection was not injected.
- Browser failed-send retry was not forced.
- Attachment upload display was source/API/test verified, not browser-upload-tested.

## 4. API integration matrix

The required Claude backend readiness document is absent. The README and route implementations provide the available local contract, but no exact handoff evidence can be marked as the final backend source of truth.

| Feature | UI | API | Connected | Browser verified | Status |
|---|---:|---:|---:|---:|---|
| Login/logout | Yes | Yes | Yes | Login yes, logout no | PARTIAL |
| Setup | Yes | Yes | Yes | Partial | PARTIAL |
| Overview | Yes | Yes | Yes | Seeded route partially | PARTIAL |
| Create/edit customer | Yes | Yes | Yes | API suite | PARTIAL |
| Create/edit order | Yes | Yes | Yes | API suite | PARTIAL |
| Garments/measurements | Yes | Yes | Yes | Seeded data | PARTIAL |
| Designs/versions/share | Yes | Yes | Yes | API suite | NOT TESTED browser |
| Production | Yes | Yes | Yes | Seeded data | PARTIAL |
| Designer messages | Yes | Yes | Yes | Yes | VERIFIED |
| Customer messages | Yes | Yes | Yes | Yes | VERIFIED |
| Message polling/read state | Yes | Yes | Yes | Yes | VERIFIED |
| Contextual comments | Yes | Yes | Yes | Order comment yes | PARTIAL |
| Internal comments | Yes | Yes | Yes | Seeded and customer visibility verified | VERIFIED |
| Attachments | Yes | Yes | Yes | API suite | PARTIAL |
| Fittings | Yes | Yes | Yes | Seeded data | PARTIAL |
| Adjustments | Yes | Yes | Yes | API suite | NOT TESTED browser |
| Payments/corrections | Yes | Yes | Yes | Seeded data/API suite | PARTIAL |
| Fulfillment/issues | Yes | Yes | Yes | API suite | NOT TESTED browser |
| Customer access/revoke/regenerate | Yes | Yes | Yes | Link generated and opened | VERIFIED |
| Portal overview/order | Yes | Yes | Yes | Yes | VERIFIED |
| Design approval/revision | Yes | Yes | Yes | No design data | NOT TESTED |
| Customer adjustments | Yes | Yes | Yes | API suite | NOT TESTED |
| Customer payments | Yes | Yes | Yes | API suite | NOT TESTED |
| Receipt/issue/feedback | Yes | Yes | Yes | API suite | NOT TESTED |
| Activity | Yes | Yes | Yes | Yes | VERIFIED |
| Settings | Yes | Yes | Yes | Account and load yes | PARTIAL |

No hardcoded or mocked records were found in the audited real browser flows. Seeded data is clearly local development data and is rendered through API responses.

## 5. Interaction audit

- Messages Send and customer Send disable when no content and preserve outgoing text on failure.
- Reply controls work in source and appear in live pages.
- Polling surfaces do not appear to duplicate message IDs.
- Comment composer offers shared/internal modes and live customer visibility.
- Activity search, category/date/filter controls and unread controls are implemented and rendered.
- Settings unsaved-change guard is implemented and confirms navigation/close with a discard modal.
- Customer preview suppresses mutation controls and displays a persistent read-only banner.
- No visible button without a label was found in the audited pages.
- No horizontal overflow was found in the audited viewport matrix.

Potential confirmed issue:

- No backend readiness document exists, blocking exact-contract signoff.
- The old HMR parse error seen during the earlier session was not reproducible after the current build passed.
- Forced offline/failure states and attachment uploads remain incomplete browser verification.

## 6. Responsive findings

Creator:

- At 360–767px: no horizontal overflow; responsive navigation behavior is implemented.
- At 768–1023px: no horizontal overflow.
- At 1024–1439px: no horizontal overflow.
- At 1440px+: no horizontal overflow.

Customer:

- No horizontal overflow at all audited widths.
- Desktop customer sidebar becomes mobile bottom navigation at smaller widths according to implementation and live snapshots.
- Conversation scrolling and portal order layout rendered without overflow.

Touch-target, modal-focus, keyboard-only, contrast and screen-reader testing remain only PARTIAL.

## 7. Accessibility findings

Positive evidence:

- Skip links exist on Creator and Customer shells.
- Main landmarks and navigation labels exist.
- Settings and activity use semantic headings and labels.
- Live order/conversation/comment pages expose accessible names in browser snapshots.
- Tabs, radio groups, progress bars and current-page links use ARIA state.

Partial:

- WCAG 2.2 AA contrast, focus order, keyboard-only workflows and modal focus containment were not fully automated.
- Custom text/phone controls need a manual screen-reader pass.
- Hidden file inputs and floating labels were not enough to prove a complete accessible-name audit.

Status: **PARTIAL**.

## 8. Missing frontend functionality

- Complete browser execution for design, fitting, adjustment, payment, fulfillment and feedback mutations.
- Forced offline/failure browser test for send retry.
- Complete browser attachment upload test.
- Full keyboard and WCAG 2.2 AA audit.
- Message edit/delete, as explicitly known limitations.
- Exact backend readiness handoff for final contract comparison.

## 9. Outstanding blockers

1. `docs/audits/backend-readiness-audit.md` does not exist.
2. No browser-seeded design exists, so approval/revision workflow could not be independently exercised.
3. No browser-seeded customer mutation data exists for all adjustment/payment/fulfillment/feedback flows.
4. Forced network failure and accessibility automation are incomplete.

## 10. Optional improvements

- Add a stable audit seed fixture that includes design versions, adjustments, fitting requests and open/completed fulfillment states.
- Add Playwright or browser integration tests for the 15-minute live round trip.
- Add explicit message send retry and offline tests.
- Add automated axe/WCAG checks to the existing test pipeline.
