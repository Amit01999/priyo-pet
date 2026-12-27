# Phase 2C — Platform stabilization

## Confirmed issues and scope

| Finding | Confirmed before Phase 2C                                                                                                                                                                                                                                            |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A6      | The admin directory returned `_id` and the browser selected `id`. Both directory and customer order views had a first-page limit. Phase 2B had already excluded unpublished checkout drafts from staff metrics.                                                      |
| A7      | Phase 2B had already removed the conflicting update operators and added deterministic, standalone-safe settings initialization and quote revalidation. The editor still coerced blank and malformed values and refreshed only its own settings query.                |
| A8      | The general clinic form logged contact details and showed a success alert without sending or saving an appointment request. The sample time list differed from the clinic's configured service hours.                                                                |
| A9      | The export API and UI omitted active search and payment filters. Existing export data included guardian, pet and payment fields, but spreadsheet timestamps used UTC and protection did not cover leading whitespace.                                                |
| A11     | Phase 2B had already joined price and stock predicates to the same eligible variant and excluded archived products. Boolean coercion, category visibility, searches and client pagination still needed work.                                                         |
| A12     | Concurrent uploads used a captured image array. Legacy URL and asset-ID arrays could not establish ownership reliably, and deletion by public ID did not verify ownership or product references.                                                                     |
| A13     | Phase 2A protected competing appointments and booking status transitions within an appointment document. Cross-collection capacity, blocks, and reopening could still interleave.                                                                                    |
| A14–A16 | Earlier phases fixed session lifecycle, payment-gated documents, payment messaging, and the stale merchant QR. Residual issues included invalid IDs and malformed inputs, placeholder actions, some date and fee presentation, and account totals based on one page. |

The [audit closure matrix](./audit-closure-matrix.md) covers all findings A1
through A16 and records the remaining scope.

## Implemented changes

- Staff customer list and detail use an explicit `id` contract and return only
  the profile fields needed in the UI. The directory and detail history paginate
  independently and show loading, errors and empty history. Staff metrics and
  the customer overview aggregate all published orders. Verified totals include
  verified cancelled payments and exclude rejected or unverified claims. The
  existing order and payment state is visible in history. No refund inference or
  historical rewrite is performed.
- The existing singleton settings service keeps the oldest established settings
  record and deterministically initializes when the collection is empty.
  Settings accept explicit nonnegative finite amounts and reject blank or
  malformed values. The editor refreshes the relevant public and scoped cart
  queries. A changed authoritative delivery charge invalidates a quoted
  checkout. Previously published totals use their saved snapshot.
- The homepage's general booking panel offers a call action using the clinic
  phone already published elsewhere in this repository. It collects no contact
  data and reports no submission or booking result. Campaign registration
  remains a separate workflow. Footer placeholders now point to real site or
  clinic destinations, and the inactive newsletter signup has been removed.
  Policy links await approved content.
- The campaign list and both exports share validated filters and sorting,
  including guardian and pet fields and payment references. Exports include all
  matching pages and remain campaign-scoped. CSV uses a UTF-8 BOM for
  spreadsheet import, spreadsheet formulas are neutralized, and timestamps use
  Dhaka local time. Excel keeps numeric totals and slot numbers numeric. Both
  exports are buffered as before.
- Catalogue filtering matches category, search and eligible SKU conditions
  together. Explicit false stock filters are respected. Public category and
  product results exclude inactive and archived categories or products. Archived
  categories retain product references. Staff can still manage products in
  inactive categories. Sorting and pagination use stable order across pages.
  Product lists only present the eligible matching variants for an active price
  or stock filter. The product detail retains the currently enabled assortment.
- Managed images have an ordered URL and public-ID association derived from the
  server's upload record. Overlapping upload batches preserve selection order
  and edits to existing images. Save waits for pending uploads. The owned draft
  cleanup checks saved product references, standard Cloudinary delivery aliases
  and saved order image URLs before deletion. A failed product write leaves
  previous assets intact. Failed provider deletion stays visible as `Removing`
  in the asset collection and can be retried. Unknown legacy assets remain
  attached by URL and outside automatic deletion. Closing the editor attempts
  cleanup of uploaded drafts, including uploads that finish after close.
- Staff ID routes validate before querying MongoDB. Shared validation handles
  real calendar dates and malformed or out-of-range numeric fields.
  Duplicate-key and malformed requests return controlled conflicts or validation
  responses. Generic failures omit underlying database messages. Business-facing
  dates and amounts in the touched screens use Dhaka and BDT presentation. The
  campaign fee is taken from the campaign API, and the home campaign links use
  the existing content registry.

## Appointment concurrency and recovery

All guarded campaign writes acquire a durable row keyed by
`campaign:<campaignId>` before loading current settings and checking
availability. The unique MongoDB document identifier arbitrates writers across
processes. It covers new public bookings, walk-ins, reopening, block/unblock,
day state and schedule edits. Appointments continue using the existing partial
unique indexes and Phase 2A conditional state updates. Cancellation and
rejection still release capacity in the appointment write. Notification dispatch
occurs after the scheduling guard is released.

Config edits validate the merged registration window and the full daily grid. A
day must be configured, and a whole slot must fit within its Dhaka calendar
date. A reduction cannot leave an active booking or block beyond the limit. The
existing staff walk-in bypass of the public window and day closure remains
supported. Reopening still requires a future, unblocked slot on an open day.
Public availability reflects the backend window and per-day status, with staff
block notes visible only in the admin console. A read can become stale before
submission, so mutation checks remain authoritative.

The guard deliberately has no TTL. It is released after acknowledged success or
known business conflict. An ambiguous write or interruption holds the guard and
limits the effect to that campaign. This avoids a timed lease expiring while an
older process still has a write in flight. For operational recovery, stop
affected writers and confirm outstanding commands have finished, reconcile the
campaign's appointments, blocks, and schedule, then have an authorized operator
remove only the reconciled guard for the recorded owner. The same rule applies
to the separate `shop:product-images` guard. Do not automate age-based guard
deletion. Reads remain available during recovery. No replica set or
multi-document transaction is required.

## Schema, API and configuration

| Area                                | Change                                                                                                                                                                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `operationguards`                   | Unique key, owner token and start timestamp. Startup initializes the collection. Retained guard records are operational indicators and have no TTL.                                                                                                                |
| `productimageassets` and `products` | Provider public ID, unique delivery URL, staff upload identity and lifecycle state. Product `imageAssets` records proven associations in display order. Existing `images` and `imagePublicIds` remain available for compatibility.                                 |
| `categories`                        | Optional archive timestamp. Archive hides the category while preserving references and permitting reuse of its storefront slug.                                                                                                                                    |
| Customer endpoints                  | Staff directory and detail return `id`, the staff detail accepts `page` for order history, and `recentOrders` remains available with page metadata. Owner-only `/api/customer/orders/summary` provides counts and verified amounts across all published orders.    |
| Catalogue and export                | Catalogue resolves explicit stock flags, validates price ranges, and accepts stable sorting. CSV and Excel use the same filter and sort options as the staff list, omitting pagination. Invalid IDs and malformed input retain the existing error-envelope format. |
| Settings and campaign configuration | No new environment variable or default charge. The shared deployment configuration still supplies the bKash recipient. The existing campaign UI switch remains off and uses the API window when enabled.                                                           |

## Files changed

| Area                     | Main paths                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Campaign                 | `server/src/services/{appointment,campaign,slot,slotAdmin,export,operationGuard}.service.ts`, `server/src/models/OperationGuard.model.ts`, campaign, slot and appointment validators and controllers, `server/src/utils/csv.ts`, `server/src/config/timezone.ts`, `src/pages/{CampaignLanding,admin/AdminAppointments,admin/AdminSlots,admin/AdminDashboard}.tsx`, campaign components, configuration and registry.  |
| Customer and shop        | `server/src/domain/adminCustomer.ts`, customer, order, category and product services, staff customer and settings controllers, customer order routes, shop catalogue validators, `src/pages/{account/AccountOverview,account/AccountOrders,admin/AdminCustomers,admin/AdminShopSettings,admin/AdminShopDashboard,admin/AdminShopOrders,admin/AdminProducts,shop/Shop}.tsx`, scoped shop API helpers and `ListPager`. |
| Images                   | `server/src/{services/productImages.service,models/ProductImageAsset.model,models/Product.model,controllers/adminProduct.controller,utils/cloudinary}.ts`, `src/components/admin/{ProductFormDialog,ProductImageUpload}.tsx`, `src/lib/orderedUploads.ts`.                                                                                                                                                           |
| Validation and contact   | `server/src/validators/primitives.ts`, `server/src/middlewares/errorHandler.ts`, `server/src/routes/admin/shop.routes.ts`, `src/components/{BookingSection,Footer,Header,HeroSection}.tsx`, `src/config/clinicContact.ts`, `src/lib/{commercialFormat,api/client}.ts`.                                                                                                                                               |
| Verification and reports | `server/tests/{integration/phase2c.platform.test,integration/phase2c.images.test,integration/adminProduct.imageCleanup.test,frontend/platformStabilization.test,setup}.ts`, both Phase 2C reports. The original image cleanup assertions now use fixtures with recorded upload ownership.                                                                                                                            |

## Verification

| Check                             | Result                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full backend suite                | **PASS**. 120 passed, 0 failed using isolated standalone MongoDB 7.0.24.                                                                                                                                                                                                                                                                          |
| Full frontend suite               | **PASS**. 16 passed, 0 failed across 4 files.                                                                                                                                                                                                                                                                                                     |
| Final customer and platform rerun | **PASS**. All 11 focused platform cases passed after the legacy `isActive` check, including campaign collision, public block-note privacy, settings and export cases.                                                                                                                                                                             |
| TypeScript and production builds  | **PASS**. Frontend app and Vite tooling checks, backend no-emit check, Vite production build and Express TypeScript emit. Vite reported its existing Browserslist and chunk-size warnings.                                                                                                                                                        |
| Static checks                     | **PASS**. Targeted frontend ESLint returned no errors. It reported one hook warning for deliberately reading the final save result when the image editor unmounts. Git whitespace checks passed.                                                                                                                                                  |
| Local Chromium                    | **PASS**. The compiled app and isolated MongoDB exercised the clinic phone link with no request form, stacked catalogue filters and pagination, customer details and verified cancelled orders, fee validation and persistence across reload, and concurrent image ordering with a mocked upload failure. External browser requests were blocked. |
| Hosted verification               | **UNVERIFIED**. Production data, hosted deployment behavior, external asset ownership, merchant transfers and notification delivery were outside these checks.                                                                                                                                                                                    |

The Phase 2C suites add 16 backend and 3 frontend tests in
`phase2c.platform.test.ts`, `phase2c.images.test.ts` and
`platformStabilization.test.ts`. The suites retain all 117 baseline tests, for
136 passing automated tests in total.

## Remaining limits and owner decisions

- The public clinic number and hours were reconciled against consistent
  repository content. The owner should confirm current hours, emergency
  handling, and ownership of the existing social links before publishing further
  scheduling or contact features. Review approved privacy and terms content
  before reinstating those links. No clinic visit or external message was
  submitted during testing.
- Confirm the configured bKash destination and, if a future QR is requested,
  supply an approved asset tied to that destination. The current booking and
  storefront experience uses the configured number. Payment verification is
  manual and verified amounts are gross payments. Refund accounting and
  statement reconciliation remain separate business work.
- MongoDB exports buffer full matches. Review large export memory use, catalogue
  substring search cost, and contention on limited schedule or image guard keys
  under representative load. Hard browser or network interruptions can leave
  draft image uploads without a cleanup request. Retained `Removing` rows and
  unreferenced uploaded assets need authorized reconciliation. Unproven legacy
  image identity and assets referenced outside this product catalogue require
  owner review before cleanup.
- Deployment requires the API and SPA together and all prior writers drained.
  Old workers and direct scripts can bypass new guards and references. Keep
  indexes ready before opening operator writes. Existing historical catalogue
  category and image associations are not bulk-rewritten. On authorized staging
  data, check for preexisting booked-and-blocked slots, out-of-range grid rows,
  duplicate settings, and legacy image references before operational rollout.

## Readiness for Phase 3 planning

The locally verified platform is ready to begin Phase 3 database architecture
and migration planning. No critical blocker was identified for planning.
Preserve the existing invariants and replay protections in the migration design.
Production rollout and cutover require an authorized reconciliation of existing
records, owner confirmation of business settings, and an operational procedure
for retained guards and asset cleanup.
