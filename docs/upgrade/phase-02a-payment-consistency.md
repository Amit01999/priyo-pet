# Phase 2A — Payment and workflow consistency

## Pre-change trace

Phase 1 and Phase 1.1 supply authenticated staff and customer sessions, appointment campaign isolation, and customer order ownership. Phase 2A uses those boundaries.

| Workflow | Existing entry points and state |
| --- | --- |
| Campaign intake | The gated public appointment form collects manual bKash payment reference and attestation. Public submission and admin walk-in creation require them, and the API records a 70 BDT fee with Pending booking, Pending Verification payment and an active slot claim. Campaign dates, existing blocks and unique partial indexes control bookability. The vaccine is advertised as free and the service fee is still required. The source has no supported free booking or waiver path. |
| Campaign operations | Admin generic status moves Pending to Confirmed or Cancelled, Confirmed to Completed or Cancelled, and Cancelled to Pending without examining payment or, on reopen, the current slot rules. The payment handlers move the booking first, then write payment audit data. A confirmed but unpaid record can be stranded by the old transition rules. |
| Shop checkout and fulfillment | Checkout reserves stock per line and saves Pending order plus Pending Verification payment. Admin generic actions move Pending to Approved, then through Processing, Shipped and Delivered without examining payment. Staff can cancel Pending, Approved or Processing orders. Customers can cancel their own Pending order, with the eligibility read separate from the actual update. Verification and rejection write fulfillment state and payment state separately. Cancellation credits stock before writing Cancelled, so concurrent requests or a failed order write can over-credit it. |
| PDFs and delivery | Admin ticket and invoice routes have no payment eligibility check. Customer invoices check owner and payment status only. The ticket QR encodes the booking reference and has no verification endpoint. Payment email handlers run after service writes, but failures can still escape the service through provider calls or a customer lookup. The booking and order confirmation screens claim more than the committed state or known mail outcome. The payment screens show a bundled QR separately from the configured merchant number. |

MongoDB initialization uses a URI and indexes. It does not require a replica set or use multi-document transactions. Local tests provision standalone MongoDB, and the hosted topology is outside verification.

## Intended appointment transitions

| Current booking and payment | Action | Result |
| --- | --- | --- |
| New paid submission | Register with bKash reference | Pending and Pending Verification. Active slot claim. |
| Pending and Pending Verification | Verify | Confirmed and Verified. Audit timestamp and staff ID set in the same write. |
| Confirmed and Pending Verification (historical) | Verify explicitly | Confirmed and Verified. Audit data recorded without another status transition. |
| Pending or Confirmed and Pending Verification | Reject | Cancelled and Rejected in one write. Release slot and retain resolution audit and reason. |
| Pending or Confirmed | Cancel | Cancelled, release slot, preserve payment state. |
| Cancelled with Pending Verification or Verified | Reopen | Pending with prior payment unchanged. Staff can reopen only an eligible future slot on an open campaign day, within campaign range and clear of blocks and competing active claims. Staff reopen does not depend on the public registration window. A previously verified reopened appointment can be confirmed without verifying again. |
| Cancelled with Rejected or unknown payment | Reopen | Reject transition. A rejected booking requires a new request with payment for review. |
| Pending and Verified | Confirm by status action | Confirmed and Verified. |
| Confirmed and Verified | Complete | Completed and Verified. |
| Other, unverified progression, completed or duplicate payment action | Change | Reject. Tickets require Confirmed or Completed plus Verified. |

## Intended order transitions

| Current order and payment | Action | Result |
| --- | --- | --- |
| New checkout | Submit bKash claim | Pending and Pending Verification. Existing stock reservation behavior. |
| Pending and Pending Verification | Verify | Approved and Verified, with one approval history entry and one shared timestamp for payment/history. |
| Approved and Pending Verification (historical) | Verify explicitly | Approved and Verified. Existing approval history is retained without duplicate approval. |
| Pending, Approved or Processing and Pending Verification | Reject | Cancelled and Rejected, one history entry, payment audit and a durable pending stock restoration marker. |
| Pending and Verified | Approve by status action | Approved and Verified. Preserve payment audit. |
| Approved, Processing or Shipped and Verified | Advance | Processing, Shipped or Delivered respectively. One history entry per transition. |
| Pending, Approved or Processing | Cancel as staff | Cancelled, preserve payment state, record history and restore stock. |
| Pending owned order | Cancel as customer | Same cancellation semantics. Ownership and current state checked on the write. |
| Cancelled with a Phase 2A restoration marker still pending | Retry eligible cancellation or rejection | Finish stock recovery without repeating the business transition, history or notification. |
| Other, unpaid progression or duplicate completed action | Change | Reject. Invoices require Verified payment and Approved, Processing, Shipped, Delivered or Cancelled status. A verified cancellation retains its historical invoice and does not imply a refund. |

## Consistency design

Conditional same-document updates will commit payment, business status and audit changes together. The slot claim remains protected by the existing appointment indexes. Standalone-compatible cancellation will leave a durable recovery marker on the order. Product restoration will use a per-order-line receipt written atomically with the stock credit, so eligible retries can resume from any completed line without repeating adjustments. New order snapshots will retain the existing cart variant ID for cancellation. Historical variant snapshots can only use an unambiguous existing label. Missing or changed targets will be left pending for review. Direct booking and reopening still share the existing cross-collection capacity limit with staff slot blocks.

Notification attempts will occur after the winning database transition. Duplicate calls will not re-send the payment notification, and provider failures will be logged without changing the committed state. Mail attempts do not establish delivery. Existing SMTP and document styling are retained.

## Implementation

- Added shared payment rules for staff actions, customer cancellation, and document eligibility. Both the Express services and SPA consume these rules. Campaign writes still include the campaign ID and appointment ID. Customer order reads, cancellations and invoices still check ownership.
- Appointment workflow writes compare the prior booking status, payment status, active flag and document version. The update writes the booking state, payment decision, audit fields and slot-active flag together. The version guard also distinguishes a cancelled and reopened booking from its earlier state. Reopening checks the campaign, date, slot range, day status, time and block. Existing unique indexes arbitrate competing active slot claims.
- Order workflow writes compare the prior fulfillment state, payment state and active flag. Customer cancellation also compares the owner in the write. The update commits business state, payment decision, audit and history in the same document. An explicit verification of a historical Approved/Pending Verification row records payment audit without duplicating the approval entry. Cancelling a paid order preserves the verified state and does not create a refund.
- Cancelling or rejecting an order records Pending stock restoration in the order update. Its product credits use durable receipts keyed by order ID and line index. A product update tests for the receipt, credits the exact stock counter and adds the receipt together. Re-running recovery only credits lines without a receipt. Staff can retry pending restoration from the order dialog. An original customer cancellation can also be retried through the same owner-scoped cancellation API while stock recovery is pending. Once all credits succeed, the order records Completed stock restoration. A failed or uncertain stock write leaves a pending marker and a log. The payment/cancellation response still reflects the committed business state.
- New checkout snapshots include the selected variant ID for reversal. A legacy order can resolve a variant through a unique current label. A missing or ambiguous product or variant leaves the restoration pending for review. Existing checkout reservation and compensation mechanics remain the Phase 2B dependency.
- Admin tickets require Confirmed or Completed and Verified. Both invoice routes use the same eligibility rule, and the customer route also checks ownership. Missing or malformed record IDs return 404 and an authorized but ineligible document returns 403. Invoice headers distinguish order and payment state. The booking QR label accurately identifies a booking reference.
- The form and storefront report submission separately from verification and use the current fetched state when displaying order confirmation. Staff controls use payment eligibility and share a busy state for conflicting actions. The browser shows the current configured bKash number and disables payment submission while it is missing. The static QR target was removed from the two payment panels because the asset is not bound to the runtime recipient. Existing layout, manual bKash Send Money, reference submission and branding are retained.
- Only the winning transition attempts its corresponding payment notification, after the database write. Neither duplicate review requests nor stock recovery retries resend it. A failed SMTP attempt, attachment build or customer lookup is logged and leaves the committed business outcome intact. Submission and admin screens avoid claiming dispatch or delivery. Repeat downloads render the same eligible historical document on demand. They do not create a new invoice record or send mail.

### API entry points

| Workflow | Existing routes used by the corrected workflow |
| --- | --- |
| Campaign submission | `POST /api/public/campaigns/:slug/appointments`. The API records the bKash claim and the slot reservation together in the appointment. |
| Staff campaign decisions and ticket | Under `/api/admin/campaigns/:slug/appointments/:id`, `PATCH /status`, `PATCH /verify-payment`, `PATCH /reject-payment`, and `GET /ticket.pdf`. The staff session and resolved campaign scope all four operations. |
| Customer shop | `GET /api/public/shop/payment-info` supplies existing merchant instructions. `POST /api/customer/orders` records a claim and creates an order. Under `/api/customer/orders/:id`, `PATCH /cancel` and `GET /invoice.pdf` check the active customer and order owner. |
| Staff shop decisions and invoice | Under `/api/admin/shop/orders/:id`, `PATCH /status`, `PATCH /verify-payment`, `PATCH /reject-payment`, and `GET /invoice.pdf` require an active staff session. |

## Historical data and read-only reconciliation

The new rules do not backfill status, staff IDs, stock, or payment fields. A pending verification on an old Confirmed booking or Approved order can be reviewed explicitly. An old unverified Processing, Shipped or Delivered order cannot use verification to rewrite fulfillment history through this phase's endpoints. Escalate those records for reconciliation with the original payment evidence and operational history. A historical booking without a payment flag does not establish an exemption. A paid cancellation stays Verified and is valid historical invoice evidence. Previously downloaded documents remain outside API access control.

On an isolated, authorized copy, list only record IDs and relevant fields for these cases. Export or review by campaign/order ID and keep payment references and contact details out of shared reconciliation reports.

| Collection | Read-only groups for review |
| --- | --- |
| `appointments` | Confirmed or Completed where payment is not Verified, Rejected where booking is not Cancelled, and discrepancies between Cancelled and the active slot flag. Compare the campaign timezone, slot and booking history before proposing changes. |
| `orders` | Approved, Processing, Shipped or Delivered where payment is not Verified, Rejected where the order is not Cancelled, and Verified records with incomplete staff/timestamp audit. Treat Verified Cancelled records as a separate payment review group, not automatic refund candidates. |
| Stock restoration | Phase 2A Cancelled orders with `stockRestorationStatus: 'Pending'`, compared to product receipts and current variant IDs. Historical Cancelled orders with no such marker require evidence from operations. No evidence in the model establishes whether older cancellation code already credited their stock. |
| Payment references | Existing uniqueness is scoped to active records in each flow. Where one reference appears on multiple records across old cancellations, campaigns or domains, reconcile the manual payment evidence before accepting a second application. |

Skip destructive or automated repair during reconciliation. The product receipt is internal and does not represent authorization for operators to manually credit a missing product or variant. Restoring a deleted inventory item and deciding how to reconcile its units are separate operational decisions.

## Files modified

| Area | Paths |
| --- | --- |
| Shared payment policy and notifications | `server/src/domain/paymentWorkflow.ts`, `server/src/config/constants.ts`, `server/src/notifications/{afterCommit,emailTemplates,shopNotifications}.ts` |
| Appointment decisions and tickets | `server/src/services/{appointment,payment,pdf}.service.ts`, `server/src/models/Appointment.model.ts`, `server/src/controllers/adminAppointment.controller.ts` |
| Shop decisions, recovery and invoices | `server/src/services/{order,orderStock,product}.service.ts`, `server/src/models/{Order,Product}.model.ts`, `server/src/controllers/{adminShopOrder,order}.controller.ts` |
| SPA controls and messages | `src/lib/{api/types,paymentMessages}.ts`, `src/components/admin/{AppointmentDetailDialog,ShopOrderDetailDialog}.tsx`, `src/components/campaign/AppointmentForm/{AppointmentForm,StepPayment}.tsx`, `src/pages/shop/{Checkout,OrderConfirmation}.tsx`, `src/pages/account/AccountOrders.tsx`, `src/pages/admin/AdminShopDashboard.tsx` |
| Regression tests and report | `server/tests/integration/{phase2a.appointmentWorkflow,phase2a.orderWorkflow}.test.ts`, `server/tests/frontend/paymentWorkflow.test.ts`, `server/tests/setup.ts`, `docs/upgrade/phase-02a-payment-consistency.md` |

## Verification

| Check | Result |
| --- | --- |
| Complete backend suite | **PASS**. 82 passed, 0 failed across 17 files, using isolated standalone MongoDB 7.0.24. |
| Complete frontend suite | **PASS**. 10 passed, 0 failed across 2 files. |
| TypeScript | **PASS**. Frontend app and tooling projects and backend no-emit checks. |
| Production builds | **PASS**. Vite SPA and Express TypeScript builds. Vite reported Browserslist data and bundle-size warnings. |
| Static checks | **PASS**. Focused lint and Git whitespace checks. |
| Local browser | **PASS**. Chromium ran against compiled API and SPA with an isolated local MongoDB and test-mode notifications. Checked storefront pending copy and the configured bKash instructions, pending and verified shop controls, campaign controls and an eligible ticket download, and an owned invoice download with verified customer copy. |
| Hosted database or mail delivery | **UNVERIFIED**. No production or hosted staging connection, real notification or payment was used. |

The 21 new backend tests exercise campaign eligibility and capacity, owner and campaign scope, duplicate actions, conflicting transitions, injected database and notification failures, invoice and ticket authorization, and exactly-once stock credits across recovery attempts. Three new frontend tests cover visible action eligibility and submission and verification copy. A concurrent build and early suite run hit the local MongoDB startup deadline. The local fixture now allows 30 seconds for startup. Existing test assertions remain intact.

## Deployment and Phase 2B boundaries

- Roll out the API and SPA together. Every order-writing worker must use the new conditional transitions before operators act on pending stock recovery. Existing eligible sessions, paths and manual payment inputs continue. Confirm the existing merchant number before opening checkout or campaign intake. Orders gain optional variant ID and restoration fields, and products gain an internal receipt array. The app uses these fields without a required backfill, database migration, new environment variable or transaction prerequisite. An older API must not process Phase 2A cancellations concurrently.
- Stock recovery is eventually consistent across documents. A process or network failure can leave credits pending until retried. A confirmed, already-credited line is not retried as a fresh credit for the same stable product and order line. Deleted product documents and missing or ambiguous variants require review. Receipt arrays grow on long-lived products and need a planned retention or ledger design before they approach document size constraints. No product receipt cleanup runs in Phase 2A.
- Checkout stock decrement predicates, cart clearing, cross-request checkout idempotency, stock adjustments during product edits, historical variant identity and the refund ledger remain Phase 2B or later work. The appointment workflow protects competing bookings but does not serialize cross-collection staff slot block or campaign capacity edits with claim writes.
- Notifications are best effort. A process exit after the commit can lose a notification, and SMTP acceptance is not delivery confirmation. A later customer or staff download remains available when the record is eligible. No offline delivery job, production connection or real payment/provider action was part of verification.
