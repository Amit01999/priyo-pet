# Phase 3B.5 · PostgreSQL campaigns, scheduling and file assets

## Implementation and source behavior

This phase implements two isolated PostgreSQL domains. The existing Express and React application still uses MongoDB and its configured provider integrations. PostgreSQL uses Drizzle, node-postgres and the existing transaction runner, identity, catalogue and shop order relationships. All new HTTP adapters live under `server/tests/postgres`. The public campaign booking UI remains disabled in `src/config/appointmentBooking.ts`.

The implementation traces `Campaign.model.ts`, `Appointment.model.ts`, `SlotBlock.model.ts`, `campaign.service.ts`, `appointment.service.ts`, `slot.service.ts`, `slotAdmin.service.ts`, `payment.service.ts`, `dashboard.service.ts`, `resolveCampaign.ts`, `export.service.ts`, `pdf.service.ts` and their controllers. MongoDB uses a campaign operation guard, virtual slots and partial uniqueness for an active slot, guardian/mobile and pet, and payment reference. Its admin walk-ins bypass the registration window, a closed day and past-slot checks. A pending or verified cancellation may reopen to Pending only with eligible capacity. A rejected payment cannot reopen. Completed bookings continue to occupy their original slot.

For images, the review covered `ProductImageAsset.model.ts`, `productImages.service.ts`, `product.service.ts`, `cloudinary.ts`, Phase 3B.3 product associations and Phase 3B.4 historical order lines. The source checks ownership, shared images, historical references and the outcome of deletion. URL-only source links require conservative retention. The original audit, audit closure matrix, prior security and operational reports, revised architecture/requirements and UI handoff define the preservation scope. The originally attached PDFs were unavailable at their earlier paths, so the versioned V1/V2 requirements traceability and owner decision registers supplied the reviewed PDF requirements.

## Campaign schema and authorization

```mermaid
erDiagram
  CAMPAIGN ||--|{ CAMPAIGN_DAY : configures
  CAMPAIGN_DAY ||--o{ APPOINTMENT : scheduled_for
  CAMPAIGN_DAY ||--o{ SLOT_CLAIM : occupies
  APPOINTMENT o|--o| SLOT_CLAIM : active_booking
  APPOINTMENT ||--o| PAYMENT_CLAIM : submits
  PAYMENT_CLAIM ||--o| PAYMENT_DECISION : resolves
  STAFF_ACCOUNT o|--o{ PAYMENT_DECISION : attributes
  APPOINTMENT ||--o{ APPOINTMENT_HISTORY : records
  APPOINTMENT ||--o| APPOINTMENT_REQUEST : replays_receipt
  APPOINTMENT ||--o{ NOTIFICATION_INTENT : records
  CAMPAIGN o|--o{ RECONCILIATION : holds_evidence
```

`priyopet_campaign` has ten tables. Campaigns and appointments have UUID primary keys and retain 24-hex public IDs and source IDs. The appointment links to the exact campaign and day through a compound foreign key. Guardian, contact, animal, consent, local date/time, original fee, ticket and historical snapshot fields remain separate from shop customer accounts and future permanent CRM profiles. Applicant and pet details use snapshot columns and a bounded payload validated by the shared appointment schema for new submissions. No household deduplication or automatic CRM link occurs. Same phone plus a different pet is still valid. Archived appointments retain finance, ticket and history evidence while disappearing from operational listing and metrics.

Role checks use server-derived principals and active PostgreSQL staff accounts. All scoped reads and writes resolve the campaign, then use the appointment's campaign FK and public ID together. Public availability excludes both applicant details and block reasons. Staff list, notes, payments, ticket reads, PDF generation, exports, scheduling and campaign reconciliation require staff authorization. Existing staff authorization means `admin` or `superadmin`. Inactive details remain visible to staff in the isolated setup tools. Runtime exposure and permission expansion are later gates.

## Scheduling, transactions and request recovery

- Each scheduling command starts by locking the existing campaign row. It validates real Dhaka calendar dates, slot duration, local end boundaries, campaign and per-day limits, window, public day access and elapsed slots. Fee values are exact BDT minor units. The source fee remains the default when the old schema lacks a fee field.
- `campaign_slot_claims` is the single occupancy table for blocks and bookings, keyed by `(day_id, slot_number)`. A record holds a booking or a staff block. Compound FKs prevent cross-campaign or wrong-slot ownership. Database triggers enforce effective schedule and capacity. A deferred check ties active appointments, slot occupancy, payment and decision state together at commit. Schedule edits that would move an occupied slot, shrink past an assigned slot or remove its date fail. Public day closure leaves already accepted appointments intact.
- Booking writes the applicant and consent snapshot, pending payment, slot claim, initial history, received intent and optional replay evidence in one transaction. Cancellation, archive and rejection remove the slot in the same transaction as their business effects. A valid reopen can reacquire the exact slot only where currently open, eligible and in the future. If the schedule moved the slot, reopening conflicts rather than displaying a stale reporting time. Existing same-campaign payment and guardian/pet uniqueness still applies. Duration stays locked once appointment history exists.
- An isolated adapter can accept a random 32-byte request token. Only its digest and a normalized-payload fingerprint are stored, scoped by campaign and either public or staff operation. A matching public retry gets the original minimal receipt with no applicant or payment data. A conflicting payload gets a 409. Active booking safeguards cover callers without a token. On an uncertain acknowledgement, a keyed retry checks the committed record before attempting availability, and the service itself does one fresh read after a recognized transport failure. A failed transaction leaves no durable effects. Client token transport and keyless legacy behavior belong to the parity backlog.

Campaign-wide locking keeps configuration edits, bookings and blocks on one ordering boundary while allowing different campaigns to proceed independently. A draft loan of capacity is unnecessary because PostgreSQL publishes all writes at commit. Indexes cover campaign/date, campaign/status/day, historical ordering, partial active applicant and payment uniqueness, and selected trigram search fields. Restrict production DDL/migration identity separately from business DML. Local tests use an isolated role without superuser, role creation, database creation, replication or bypass-RLS flags.

## Payment and lifecycle matrix

`Claim` means manually submitted bKash Send Money evidence. It does not move money or create a refund or invoice payment allocation. Each appointment may have one authoritative decision with the original staff operator, date and rejection reason. The operational legacy flow requires bKash attestation, including staff walk-ins. Missing legacy payment data stays unresolved and confers neither exemption nor ticket eligibility.

| Original | Original payment | Actor and action | Preconditions | Result and payment | Capacity and history | Ticket and intent |
| --- | --- | --- | --- | --- | --- | --- |
| New | Submitted reference | Public registration | Active/open campaign and day, future slot, claim uniqueness | Pending / Pending Verification | Acquire one slot and append initial history | Ticket unavailable, one received intent |
| New | Submitted reference | Staff walk-in | Active campaign and configured free/unblocked slot | Pending / Pending Verification | Acquire one slot and append attributed history | Ticket unavailable, one received intent |
| Pending or legacy Confirmed | Pending Verification | Staff verify | Active appointment, valid claim and no prior decision | Confirmed / Verified | Retain slot, append decision and history | Eligible, single verification intent can carry ticket |
| Pending or legacy Confirmed | Pending Verification | Staff reject | Active and awaiting review | Cancelled / Rejected | Release slot, append decision and history | Ineligible, single rejection intent |
| Pending or Confirmed | Original payment | Staff cancel | Existing state accepts cancellation | Cancelled / original payment | Release slot once and append history | Ineligible, status cancellation intent |
| Cancelled | Pending Verification or Verified | Staff reopen | Active campaign, configured open day and future free slot, active uniqueness passes | Pending / original payment | Reacquire one slot and append history | Ineligible until confirmed, status intent |
| Pending | Verified | Staff confirm | Existing state allows confirmation | Confirmed / Verified | Retain slot and append history | Eligible, confirmation intent |
| Confirmed | Verified | Staff complete | Existing state allows completion | Completed / Verified | Retain slot and append history | Eligible, completion intent |
| Cancelled | Any | Repeat cancel | Same cancelled appointment | Original state and evidence | No new history or capacity effect | No new intent |
| Any accessible appointment | Original payment | Staff archive | Campaign-scoped lookup | Original statuses, archived and inactive | Release occupancy, retain immutable evidence | Operational detail/PDF unavailable |

The same campaign keeps its existing normalized active reference uniqueness. Trimming and case folding support comparisons with shop claims. Staff review looks at matching active or verified evidence. Rejected and unverified cancelled claims no longer count as active; verified cancellations remain visible to advisory checks. Reciprocal SQL reads use currently committed data. Two simultaneous submissions may both succeed, and staff review after commit observes both. D07 still decides policy on recognition across campaigns, shop and future clinical invoices. Payment allocations and refunds should point to the original decision and preserve separate semantic states.

## Tickets, reporting and notifications

Verified Confirmed/Completed bookings can use the existing PDF template and the recorded or derived ticket reference. A booking identifier in a PDF is not a public document verification system. D22b retains independent QR privacy, revocation and authority gates. CSV and Excel use the same predicates, campaign condition and stable sorting as the list. They export all matching rows and retain Bengali text, literal spreadsheet cells, original local scheduling values and Dhaka timestamps. Missing historical timestamps stay blank. Dashboards count eligible records, active slots and staff-visible payment states. Gross verified fees include verified payments whose appointments later cancelled and do not describe earned revenue or confirmed delivery.

Campaign notification intents follow the shop outbox pattern. Creation, decisions and status changes record the relevant event with the aggregate revision in the same commit. Historical conversion creates no intents. Rolling back any write also rolls back the notification. The future Phase 10 dispatcher should use an authorized union or a common stream of shop and campaign intents, per-channel consent rechecks, bounded retries, leases and provider acceptance evidence. These stages claim no external delivery.

## Asset relationships and lifecycle

```mermaid
erDiagram
  STAFF_ACCOUNT o|--o{ ASSET : validates_upload
  ASSET ||--o{ DELIVERY_URL : has_evidenced_alias
  DELIVERY_URL o|--o{ PRODUCT_IMAGE : matches_explicit_url
  DELIVERY_URL o|--o{ ORDER_LINE : matches_immutable_snapshot
  ASSET ||--o| CLEANUP : fences_removal
  ASSET o|--o{ ASSET_RECONCILIATION : preserves_uncertainty
```

`priyopet_files` has an asset authority, exact delivery URLs/known aliases, a cleanup record and reconciliation evidence. A trusted provider supplies the stable provider/account key and returns attested draft evidence to a staff-scoped API. URL text alone does not prove ownership. Product images and order snapshots stay in the existing commerce and sales tables. Reused URL aliases map to one stable asset. Existing unregistered URLs remain intact. Archived product images still count as references. Detached image rows retain ordering and historical associations, and immutable checkout images block provider cleanup even when the product no longer shows them.

Append operations take the existing product lock and keep all prior valid images. Explicit replacement/reorder uses catalogue revision. A failed edit rolls back detached rows along with the product edit. Cross-reference triggers check exact registry evidence, asset state, visibility and unauthorized draft ownership. Existing unknown aliases can conservatively block cleanup but cannot establish ownership. The isolated catalogue retains the older unversioned product-update contract ahead of the route cutover. The compatibility adapter must bind revision-aware replacement when switching the image writer.

Cleanup acquires a transaction-level advisory fence also used by reference insert/update and registry aliases. It checks current product, archived product, historical order and conservative alias evidence before setting Queued. New associations cannot commit while the asset is queued, removing, failed, uncertain or removed. Processing records a numbered Removing attempt, commits, calls an isolated test double and finalizes only the matching attempt. A definite failure is retryable. An uncertain response requires provider presence evidence before retry. An interrupted Removing attempt with an object still present remains fenced until the previous attempt can be resolved. A missing object can close either uncertain state without another deletion. Legacy ownership uncertainty has no age-based purge. There is no runtime background worker.

Private assets have different purpose/visibility, and no private product response metadata or download route. The pet-photo metadata contract supports multiple future ordered links, JPG/JPEG or PNG, at most 5 MiB per asset, caption and capture date. Virus scanning, byte and signature validation, private storage ownership, signed access and download audit, version retention and backup consistency are later clinical/storage work. Lab, X-ray, medical PDF, consent, prescription and invoice files require separate owner-approved limits and policy. D10 governs access, retention and signed URL lifetime. No clinical uploads or live Cloudinary access occurred.

## Migration and reconciliation

Apply `pg:migrate`, `pg:identity:migrate`, `pg:commerce:migrate`, `pg:sales:migrate`, then `pg:campaign:migrate` to the selected guarded local target. The Phase 3B.5 journal is `priyopet_campaign_migrations`. The `0000` migration includes generated Drizzle structure, explicit creation of both namespaces, database consistency triggers and two indexes for existing product/sales URL associations. The legacy URL fixture identified an unsupported SQL suffix function, corrected by migration `0001` without altering the applied `0000` entry. Apply the complete stream before any isolated campaign/file domain use. Previous migration streams remain intact. Application rollback does not depend on this isolated schema. A future authority change requires the approved data reconciliation and rollback procedure in Phase 3C.

Synthetic source converters preserve original identifiers, timing, assignments, supply window, fees, payment decisions, original ticket references, ordered images and provider registry evidence. They hold duplicate or impossible source assignments without electing a winner, preserve inactive source state and record unresolved part-applied operation guards without interpreting them as deletion instructions. Replay uses stable source identities and never dispatches historical events. The reconciliation read reports per-day counts, active capacity, blocks, payment values and states, tickets, duplicate references and unresolved evidence. The asset importer reports managed/unmanaged, shared links, cleanup records and ownership review. This is a fixture design and diagnostic path. Actual holder/provider identity and historical exceptions require approval under D08, D10 and D14.

## HTTP comparison and verification

| Surface | Local evidence and remaining boundary |
| --- | --- |
| Public configuration, slots and booking | Actual MongoDB and test-only SQL adapters examine the same fixture configuration, slot state, validation, ID/date/fee and receipt shape. Replay tokens are additive in the isolated contract. Public browser booking remains disabled |
| Staff campaign and payments | Compare authorized list/detail, block/unblock, walk-in, decisions, cancellation/reopening and dashboard. SQL adds historical archive and review fields. Compare all configuration routes at cutover |
| Tickets and exports | Both sides use existing PDF, CSV and XLSX formatters, with staff eligibility checks. SQL retains optional explicit historical ticket references and exposes numeric fees |
| Product assets | Compare mocked upload/registration envelope, product association and authorized draft cleanup. SQL external provider attestation, asset UUID, explicit cleanup and failure states require an integration adapter |

The [Phase 3B.6 parity backlog](phase-03b-06-parity-backlog.md) preserves the five required outstanding checkout, order and invoice issues from Phase 3B.4 and consolidates earlier identity/commerce differences. Full route, staging and hosted parity are independent gates.

| Check | Final local result |
| --- | --- |
| Existing MongoDB backend and frontend | 129 backend and 40 frontend tests passed. MongoDB used cached 7.0.24 where some earlier suites requested 6.0.14 |
| Existing PostgreSQL | 37 foundation, 31 identity, 36 commerce and 35 sales tests passed |
| New PostgreSQL | 33 passed across 9 booking/payment/scoped reads, 11 concurrency, 6 asset, 3 migration/reconciliation, 3 HTTP parity and 1 query-plan case |
| Total | **341 passed, zero failures in the final suite runs** |
| PostgreSQL migration | Fresh per-suite namespaces, dependency order, two distinct journal entries after replay, guard and FK enforcement, ordinary local role flags and no Drizzle drift |
| Static and production builds | Frontend, design preview, backend and PostgreSQL TypeScript checks, scoped lint, whitespace and both production builds passed. Existing Browserslist and frontend chunk-size warnings persisted. Built frontend excluded the staff preview and fixture markers |
| Chromium and legacy startup | Built Express started with PostgreSQL unset against disposable MongoDB. Loopback Chromium verified sign-in, cart reload, checkout, manual shop approval, paid cancellation and stock restoration. Campaign public page retained the disabled booking form. In staff UI, an isolated synthetic campaign appointment moved from Pending to Confirmed with a Verified payment |

The concurrency harness observed waiting PostgreSQL sessions before releasing the campaign row, and exercised both interleavings for booking versus a block, closure, changed capacity and schedule, reopening versus a new claim, plus verify versus reject. A real connection was terminated before commit. A successful commit followed by a lost result was simulated, with the same receipt recovered. Deliberately failing payment and notification writes rolled back all effects. Asset tests used fake removal and presence checks through success, declared failure, retry and ambiguous responses. The first complete run caught the unsupported suffix function, and all 33 tests passed after the forward fix.

The query-plan fixture used 2,001 synthetic appointments and 1,500 URL records after `VACUUM ANALYZE`. Selected local PostgreSQL execution times were 0.027 ms for the one-row availability scan, 0.052 ms for the daily count using the active index, 0.105 ms for selective guardian trigram search, 0.045 ms for reference lookup, 0.662 ms for grouped dashboard status, 1.714 ms for sorted historical export, 0.067 ms for the indexed product URL lookup and 0.036 ms for the tiny cleanup queue sort. These are database execution samples for specific local queries. They do not measure end-to-end export generation, high-contention schedules, hosted workloads or owner performance acceptance.

## Files, limitations and next gate

New files include `server/src/db/postgres/campaign/`, `server/src/db/postgres/assets/`, `server/drizzle-campaign/`, `server/drizzle.campaign.config.ts`, `server/tests/postgres/campaign5*.ts` and this report plus the parity backlog. Existing package scripts, local PostgreSQL launcher dispatch, foundation typecheck, catalogue/repository integration, existing PDF/export formatter types, Chromium harness and tracker were updated. Runtime routers, environment files and React behavior remain unchanged. No dependency was added.

Campaign-wide and asset-wide coordination is intentionally coarse for the isolated existing workload. Measure lock contention and record backlog volume before deciding whether to narrow the lock scope. Whole-campaign export is still buffered to preserve current behavior. URL-only Cloudinary compatibility can require broader inspection. Memory and I/O measurements on production-sized authorized fixtures remain open. External deletion can only be reconciled against provider evidence. Hosted least-privilege, backups and deployment approvals remain open.

D01 governs the booking visibility boundary. D02 sets role approval, D03 identity reconciliation, D04 eventual clinical scheduling, D07 payment policy, D08 deployment and backup approval, D09 communication providers/consent, D10 asset and private evidence policy, D11 document and locale approval, D14 legacy exception disposition and D22b the future verification system. The isolated foundation is ready for Phase 3B.6 when authorized. Prioritize auth/session and asset safety, checkout recovery and status/ID parity, then preserve staff scheduling and public scope through route-level contract tests. Phase 3C must prove real migration readiness before any authority switch.
