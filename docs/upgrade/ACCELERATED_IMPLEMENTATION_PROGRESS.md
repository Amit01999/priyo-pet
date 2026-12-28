# Accelerated implementation progress

The isolated PostgreSQL application uses the migration chain through `0039_invoice_clinic_profile.sql`. MongoDB remains the operational system of record. The [individual tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md) retains all 86 requirement and acceptance IDs, 12 baseline IDs and 24 owner decisions.

## Round 8 release preparation

**Round 9.3.3.** Application commit `81e86bf` is verified on protected staging and the read-only candidate. Across all suites, 415 automated tests passed after rerunning one timed-out fixture setup, and all six hosted roles passed. The fresh encrypted Atlas archive `atlas-BuhxL2` restored and converted locally with matching record, payment, stock and password-hash checks. Development commit `e462cca` adds the manual Atlas UI freeze gate and content verification. Resume production migration at independent exception and writer inventory review. Explicit approval is required before any source freeze, final import or switch. Continue independent functional closure through the remaining API and localization gaps in the report. MongoDB remains authoritative and Neon production's writer login is disabled. [Round 9.3.3 evidence and exact cutover gates](round-09-03-03-readiness.md)

**Round 9.3.2 readiness.** Reviewed application commit `8b3812a` runs on both protected staging aliases and both read-only candidate aliases. Automated release, frontend and proxy suites passed 99 checks, and staging passed 17 browser checks across six roles. Dedicated Neon production has migration 39, zero business rows, a fenced writer and a verified encrypted local restore. Follow the [Round 9.3.2 report](round-09-03-02-readiness.md) for results and remaining work. For PP-67, use the local `/api/openapi.json` contract inventory to identify operations without field-level schemas. The legacy shop order list already has separate order and held-checkout response variants, so begin with routes still marked `inventory-only`. B2 staging activation and hosted asset verification await the bucket credentials. Atlas access, exception approval and named administrator onboarding remain separate gates.

**Round 9.3.1 readiness.** The owner confirmed zero repository webhooks. BePro staging and the protected read-only candidate ran commit `48cc328`. The hosted browser passed all six synthetic roles, and the candidate write gate returned `503 RELEASE_READ_ONLY`. Added restricted mutation audit, immutable issued prescription PDFs and session-scoped dashboard refresh. Guarded production migration passed synthetic writer-fence, dry-run, archive-binding and replay checks. The original archive evidence identifies four distinct missing customers, one historical stock hold and fourteen unconfirmed image references. Resume with the exception dispositions, production onboarding, independent recovery and the 17 remaining partial requirement records. The live site continues using Atlas. [Round 9.3.1 readiness](round-09-03-01-readiness.md) · [Round 9.3 checkpoint](round-09-03-launch/README.md)

**Round 9.2B BePro checkpoint.** The two new protected BePro projects are linked to `Amit01999/priyo-pet`. Both track `main` behind a build guard that permits only the CRM development branch in Preview. The reviewed local commit is `11ae9ea8b699325f4df7c6c020c6a255b423f25f`. Continue from the [BePro hosted staging checkpoint](round-09-02b-bepro-preview/README.md), including the deployment status and outstanding owner access checks.

**Round 9.2 hosted staging checkpoint.** Neon staging is migrated and holds synthetic demo records. GitHub identifies both PriyoPet Vercel projects under `amitkumar352573-gmailcoms-projects`. The current `beprobd` CLI session can access `bepros-projects` only. No development commit or push and no Vercel configuration or deployment have occurred. Resolve the project access mismatch, then verify both production branches, existing project/root assignments, protection and Preview environment isolation before publishing. See the [Round 9.2 handoff](round-09-02-hosted-preview/README.md) for the exact deployment resume point.

The isolated verification recorded 378 passing tests with zero final failures, six role sessions in Chromium, a synthetic logical restore and a gated release build. The current [Round 8 checkpoint](ROUND_08_PRODUCTION_PROGRESS.md) and [readiness report](round-08-production-readiness/README.md) contain the evidence and exact resume point. The 353-test Phase 3B.6A result remains the historical comparison. Production readiness and the outstanding requirement decisions remain open.

Round 8.1 adds the Vercel and Neon release profile, private direct upload, scoped scheduled work and a separate native archive rehearsal. The [Vercel readiness report](round-08-01-vercel-readiness/01-vercel-readiness-report.md) is the current release handoff. Preview requires a separately commissioned synthetic database and approved configuration. MongoDB Atlas continues to serve production.

## Round 7 functional review

[Round 7 report](round-07-feature-completion/README.md) · [Matrix](round-07-feature-completion/requirement-completeness.md) · [Local checks](round-07-feature-completion/verification.md) · [Remaining work](round-07-feature-completion/remaining-work.md)

The isolated development migration adds client notes, a separate WhatsApp number, pet colour and microchip, checkups, registry audit evidence and a current preventive due view. Staff can review private images, view scoped consultations, edit prescription templates with revision checks and inspect outstanding balances. Issued prescriptions preserve signer and pet snapshots. The record of an earlier payment remains distinct from subsequent cancellation, credit or refund evidence.

The UI now uses measured chart widths, mobile label/value rows, role-specific headings, expanded Bengali and English administration and localized campaign booking controls. Existing public campaign booking availability remains governed by its current switch and registration window. The live API description contains 247 operations, including 93 requests derived from validators and 239 explicitly described responses. These counts overlap.

**Resume point**. For implementation, start with the open items in the [dependency register](round-07-feature-completion/remaining-work.md), particularly approved historical lot exception resolution, financial corrections, privacy and remaining localization. For Round 8, start with the [isolated verification plan](round-07-feature-completion/round-08-preparation.md). Establish an approved test fixture for nonzero and partially paid balances and a separate stale-revision case before high-risk financial acceptance. No production cutover, external dispatch or clinical policy activation is authorized.

## Round 6.1 functional refinement

The isolated app now has a catalogue-and-cart POS, role-specific dashboard refinements, doctor-grouped day/week scheduling, separate client and pet profile sections, clinical context and prescription review, report controls, and updated legacy admin chrome. The PostgreSQL schema and posting gates are unchanged. The dev-only history importer added 16 synthetic verified shop orders and replayed without duplication.

[Round 6.1 screenshots, verification and owner walkthrough](round-06-01-ui-refinement/README.md). The backend, frontend, PostgreSQL and original prototype use ports 4406, 5176, 55432 and 5187. The next review point is owner feedback on the functional workflows and permission-dependent actions. Continue verification from the recorded open items and preserve the individual requirement statuses.

## Round 6 local functional UI review

The functional workspace now uses the prototype's compact rail and dashboard hierarchy. The increment adds role-specific queue and management summaries, scoped search, mobile navigation, an active-patient summary, a POS draft price preview, a restricted batch journal view and customer checkout/storefront localization. The synthetic review includes 40 clients, 59 pets, 40 pharmacy records and 40 storefront products. No new migration or approval change was needed.

The functional app is on ports 5176 and 4406. The separate prototype is on port 5187. [Round 6 visual evidence, routes and limitations](round-06-ui-review/README.md) records local verification. [The inventory of remaining implementation](PRIYOPET_IMPLEMENTATION_TRACKER.md) still separates policy, implementation and production acceptance.

## Earlier working-tree increments

| Area | Implementation available for isolated demonstration | Remaining code and policy |
| --- | --- | --- |
| Staff workspace and clinic | Dark teal rail, mint sections, account-scoped staff state, client and pet directory, booking preselection, appointment and follow-up lists, consultation history and files, selected prescription version review. Role-specific shortcuts and error/refresh states use live queries. | Full prototype parity, including richer appointment calendar layout, selected appointment detail journeys and dashboard reference review. D02/D04/D12/D13 control safe access, scheduling, design and measured acceptance. |
| Pharmacy and sales | Catalogue, supplier and purchase receipt, batches, reconciliation, POS, invoices, cash and returns have separate sections. Purchase and POS selection search beyond the default list. Client-to-invoice links and invoice search, status, and pagination use scoped PostgreSQL reads. | Stock re-entry, partial/repeated pharmacy fills, unresolved lots and cross-channel adjustments need approved policy and further workflow implementation. |
| Customer account | A per-account browser locale switches account navigation, overview, cart, orders and profile. Order timestamps use Dhaka time. Customers can retrieve their reference for manually reviewed clinic links. | Browser preferences do not sync between devices. Storefront, checkout, campaign and legacy admin language coverage remains, along with approved document and notification copy. |
| Reporting and operations | Product/SKU/channel filters and doctor/service filters stay consistent across screen and export. Auditors can filter by date, source and event. Gated snapshot review, held checkout and stock recovery counts, restore dates and monthly restore status are visible to eligible staff. The synthetic reconciliation command checks lot and invoice aggregate invariants. | Approved reporting recognition, financial reversals, permissions evidence, retention, backup/restore drill and hosted monitoring remain. |
| Communications | Queue, inbox, template and reminder workspaces. Approved local SMS gateway supports bounded send requests, signed delivery/opt-out callbacks, and ordered consent-checked fallback. Provider-accepted and confirmed delivery stay distinct. | Connect the chosen SMS vendor to the sandbox gateway. Approve real template, dispatch, fallback, consent, document release and provider activation policies. |
| API documentation | `openapiInputs.ts` derives request fields for identity, commerce, campaign and staff operations from runtime validators. Clinical, billing, inventory, audit and report response fields expanded. `openapiLegacyResponses.ts` documents identity, customer orders, cart, catalogue and settings response fields from the running adapters. OpenAPI output exposes operation coverage and identifies inventory-only operations. | Complete remaining route response shapes and request validators, including legacy campaign and staff reconciliation DTOs, upload/download contracts, error variants and workspace operations still listed without field coverage. D23 handoff remains. |

| Area | Working-tree increment | Open work |
| --- | --- | --- |
| Web commerce and finance | Customer order details and staff review connect quantity-bounded returns, stock disposition, refund/credit authorization and proof of settlement. Paid cancellation and its original payment remain distinct. Day/month and product exports record refunds and credits separately. | Return eligibility, authorization, credit recognition, stock re-entry and any COGS reversal require D05/D06/D18/D20. Complete shop compatibility and approved cross-channel accounting remain. |
| Inventory and prescribing | Supplier archive/restore, durable purchase replay, purchase lot/cost detail, loss classifications and loss export. Billing admits an approved current prescription item and atomically records its first dispensing with the FEFO invoice. | Stock and clinically approved dispensing policy, vendor reconciliation, rules for partial/refill or substituted fills, unresolved lot evidence and broader returns. |
| Roles, audits and localization | PostgreSQL commerce transactions check current identity, generation and area restrictions. Selected business mutations record allowlisted snapshots with staff, customer, public or automation attribution. The client phone policy can block new assignments under D03 without altering shared historical contacts. Staff dashboards show assigned or scoped queue information. | Complete audit/field inventory, deployment least privilege, required administrator MFA activation and broader bilingual coverage. |
| Communication and recovery | Opt-in periodic worker, once-per-Dhaka-day scheduling, claim and expiry maintenance, authenticated Meta inbox, approved-template reply and delayed callback failover, redacted operations health, private object mirror, scheduled separate directory backup copy and guarded retention. | Selected SMS integration, provider/queue activation and signatures, externally hosted private object gateway, restore exercise and offsite policy. |
| Privacy and API handoff | Account-scoped contact release, download and withdrawal, with separate reviewer and bounded expiration. Local OpenAPI route inventory, 51 selected field-level operations and optional offline Swagger display. | D10 broader export/erasure, file lifecycle and backup retention. Inventory-only OpenAPI operations still need typed request/response contracts. |

## Requirement status

| State | Count |
| --- | ---: |
| IMPLEMENTED — UNVERIFIED | 37 |
| PARTIALLY IMPLEMENTED | 22 |
| NOT IMPLEMENTED | 0 |
| AWAITING OWNER DECISION | 5 |
| AWAITING EXTERNAL CONFIGURATION | 5 |
| AWAITING VERIFICATION | 12 |
| FUTURE SCOPE | 5 |

Remaining partial implementation is tracked by ID. Platform, localization, audit, design and parity are PP-01, PP-02, PP-09, PP-10, PP-12, PP-14 and PP-22. Inventory and finance are PP-28, PP-39, PP-41, PP-61 and PP-65. Communications and dashboard coverage are PP-31, PP-34 and PP-37. Operational, privacy, identity and handoff are PP-45, PP-46, PP-48, PP-49, PP-51, PP-66 and PP-67. PP-15 has source implementation for all three search inputs, normalized phones, duplicate warnings and paginated UI. AC-02 retains the deferred benchmark/hosted gate, and PP-51 retains the shared-phone owner decision.

Owner or policy gates include D02/D22a administrator MFA rollout, D03 shared contacts, D04 clinical scheduling, D05/D06/D07 inventory and financial definitions, D08/D14 cutover and recovery, D09/D10/D11 communication and private document retention, D12/D13 dashboard/UI and acceptance, D15/D16/D17 clinical approvals, D18–D21 refunds, cash, stock disposition and commissions, D22b verification QR and D23 handoff. External configuration includes the Meta sandbox business, phone and templates, webhook signature/verification credentials, the chosen SMS provider, TLS SMTP, a private object gateway backed by approved object storage and independent backup storage. Provider activation and any deployment require separate authorization.

## Local setup and accounts

1. From the repository root run `server/postgres/local.ps1 -Action start -Target dev -BinDirectory <PostgreSQL bin directory>`. Set `POSTGRES_DATABASE_URL` to the dedicated `priyopet_dev_app` role on `127.0.0.1:55432/priyopet_dev` with its generated local password. Use `PRIYOPET_SQL_ISOLATED=1` and distinct 32-byte hex values for `PRIYOPET_SQL_ACCESS_KEY` and `PRIYOPET_SQL_MFA_KEY`.
2. From `server`, run `npm run pg:migrate -- dev`, `npm run pg:identity:migrate -- dev`, `npm run pg:commerce:migrate -- dev`, `npm run pg:sales:migrate -- dev`, `npm run pg:campaign:migrate -- dev`, then `npm run pg:workspace -- migrate`. To provision the first synthetic superadmin follow the bootstrap source in `server/scripts/workspace.ts`. Set `PRIYOPET_SQL_BOOTSTRAP_NAME`, an `@example.test` `PRIYOPET_SQL_BOOTSTRAP_EMAIL` and a generated `PRIYOPET_SQL_BOOTSTRAP_PASSWORD`. Run `npm run pg:workspace -- admin` and clear the bootstrap password. Use the Staff page to provision local administrators, managers, doctors and receptionists. Use `/account/register` for a generated customer account.
3. Run `npm run dev:postgres` from `server` and the project root in separate terminals. Frontend origin `http://127.0.0.1:5176`, API origin `http://127.0.0.1:4406`. Normal startup continues to use the operational MongoDB application.
4. Local operations use `npm run pg:rehearse-workspace -- reconcile` for a synthetic aggregate view and `npm run pg:workspace-backup -- <command>` for local archives. `schedule-once`, `verify`, `mirror`, `restore-due`, `restore-test` and `prune-local` have separate safeguards. Backup tooling reads `PRIYOPET_SQL_ARCHIVE_BIN`, optional approved `PRIYOPET_SQL_SEPARATE_BACKUP_DIR`, and a dedicated local synthetic restore target.
5. `npm run pg:workspace-delivery -- schedule` or `watch` runs the approved local scheduler when `PRIYOPET_SQL_BACKGROUND_APPROVED=1`; keep outbound and sandbox approvals unset for local queue preparation only. `dispatch` requires separately approved sandbox configuration. `PRIYOPET_SQL_PRIVATE_OBJECTS_APPROVED` and `PRIYOPET_SQL_PRIVATE_OBJECT_READ_APPROVED` independently govern optional mirror and proxy reads. Never enable these without an approved service and retention policy. Local docs are opt-in via `PRIYOPET_SQL_API_DOCS_APPROVED`. The optional `PRIYOPET_SQL_SWAGGER_UI_DIR` supplies pinned local assets.
6. Transaction policy flags include `PRIYOPET_SQL_WEB_RETURNS_APPROVED`, `PRIYOPET_SQL_FINANCE_POSTING_APPROVED`, `PRIYOPET_SQL_REFUND_POLICY_APPROVED`, `PRIYOPET_SQL_RETURN_DISPOSITION_APPROVED`, `PRIYOPET_SQL_INVENTORY_LOSS_POLICY_APPROVED`, `PRIYOPET_SQL_PRESCRIPTION_DISPENSE_APPROVED` and `PRIYOPET_SQL_CUSTOMER_EXPORT_RELEASE_APPROVED`. Keep each off until its policy is approved and tested. Customer release additionally requires `PRIYOPET_SQL_PRIVACY_REQUEST_POLICY_APPROVED` and an approved `PRIYOPET_SQL_EXPORT_MAX_HOURS`.
7. A separately authorized SMS sandbox needs `PRIYOPET_SQL_SANDBOX_SMS_APPROVED`, SMS in `PRIYOPET_SQL_SANDBOX_CHANNELS`, `PRIYOPET_SQL_SANDBOX_SMS_ORIGIN` on an explicit loopback port, a local gateway token and an allowlist in `PRIYOPET_SQL_SANDBOX_SMS_RECIPIENTS`. The gateway accepts `POST /v1/sms/submissions` with an idempotency key and returns either `{status:"accepted",reference}` or `{status:"rejected",retryable}`. Configure `PRIYOPET_SQL_SANDBOX_FALLBACK_ORDER` only with approved, selected SMS/email channels. The optional `/api/providers/sms/webhook` requires independent enablement with `PRIYOPET_SQL_SANDBOX_SMS_WEBHOOK_APPROVED` and `PRIYOPET_SQL_SANDBOX_SMS_WEBHOOK_SECRET`. It verifies the HMAC of the raw body in `X-PriyoPet-SMS-Signature` and accepts delivery or opt-out events. Keep all outbound flags unset for demonstrations using synthetic data alone.

## Application pages

| Audience | Local paths |
| --- | --- |
| Public | `/`, `/shop`, `/shop/:slug`, `/campaigns/:slug` |
| Customer | `/account/login`, `/account/register`, `/account`, `/account/cart`, `/account/orders`, `/account/orders/:id`, `/account/profile`, `/cart`, `/checkout`, `/order-confirmation/:id` |
| Shop and campaign administrator | `/admin/login`, `/admin`, `/admin/dashboard`, `/admin/appointments`, `/admin/slots`, `/admin/shop-dashboard`, `/admin/products`, `/admin/categories`, `/admin/shop-orders`, `/admin/customers`, `/admin/shop-settings` |
| Superadmin | `/admin/workspace?view=overview`; `calendar` availability and preventive setup; `pharmacy`, `billing`, `comms`, `reports`; `staff` directory/creation and link review; `audit` events and backup records; `settings` business, restrictions, operations and privacy. Audit snapshots require separate approval. |
| Administrator | Same workspace views as superadmin. Administrator and superadmin management, permission restrictions and restricted audit snapshots follow the server's separate superadmin checks. |
| Manager | `/admin/workspace?view=overview`, `clients` directory and record, `calendar` queue/availability/follow-up/preventive setup, `pharmacy`, `billing`, `comms` and `reports`. |
| Doctor | `/admin/workspace?view=overview`, `calendar` assigned queue/availability/follow-up and `pharmacy` read-only catalogue. A visit opens with `view=calendar&visit=<visit-id>`. Add `visitSection=consultation`, `history`, `documents` or `prescriptions`. |
| Receptionist | `/admin/workspace?view=overview`, `clients` directory/record/registration, `calendar` queue/availability/booking/follow-up, `billing` POS/invoices/outstanding/cash, and `comms` queue/inbox. |
| Local API documentation | `http://127.0.0.1:4406/api/docs` and `/api/openapi.json` when documentation is enabled |

Append `&section=<key>` to the workspace URL to open a section directly.

| View | Section keys |
| --- | --- |
| `clients` | `directory`, `record`, `registration`. A record accepts `client=<id>` and optionally `pet=<id>`. |
| `calendar` | `queue`, `availability`, `booking`, `follow-up`, `preventive`. Booking accepts a preselected client and pet. |
| `pharmacy` | `catalogue`, `purchases`, `batches`, `reconciliation`. |
| `billing` | `pos`, `invoices`, `outstanding`, `cash`, `returns`. POS and invoices accept an optional linked client. Reception records physical intake through an eligible invoice. |
| `comms` | `queue`, `inbox`, `templates`, `reminders`. |
| `reports` | `operations`, `products`, `commissions`. |
| `staff` | `directory`, `create`, `customer-links`. |
| `audit` | `activity`, `backups`. |
| `settings` | `business`, `permissions`, `operations`, `privacy`. |

The section and route links honor configured role restrictions. Serve the separate design prototype with `npm run dev -- --host 127.0.0.1 --port 5187 --strictPort` and open `http://127.0.0.1:5187/design-preview/admin`.

**Exact resume point.** PP-67 under `server/src/db/postgres/application/openapiLegacyResponses.ts`, `openapiInputs.ts` and `openapiWorkspace.ts`. Start with legacy campaign response DTOs, staff order list/detail and reconciliation variants, then workspace payment, privacy and upload contracts. Use `x-priyopet-contract-status` and `x-priyopet-contract-coverage` to inventory coverage without issuing business requests. Then finish PP-02 localization for checkout, storefront and remaining legacy pages and PP-01/10 detailed screen parity. Policy gates for stock, private records and settlement remain in place. Essential frontend and isolated backend TypeScript checks were used during coding. Automated tests, browser checks, benchmarks, builds, migrations, provider activation, restore verification and production validation remain deferred.
