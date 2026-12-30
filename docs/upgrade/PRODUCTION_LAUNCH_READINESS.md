# PriyoPet production launch readiness

Production cutover remains gated. The preceding [86-item assessment](round-09-04-02-requirement-assessment.md) remains the baseline and this document records changes to its 19 follow-up rows. The 12 preservation requirements, 24 owner decisions, and five original deferred requirements remain in the [implementation tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md) and [decision register](phase-03a-v2/09-owner-decisions.md).

## Revised release decisions

- The authorized sole developer can operate the Atlas freeze and migration in `manual-ui-single` mode. The two-person Atlas reviewer requirement came from the project runbook. The owner PDFs call for security, training, migration and acceptance but do not name a second migration operator. Separate clinical, privacy, financial and staff-account permissions still apply to those workflows. A distinct contractual or organizational reviewer requirement, if applicable, would still control.
- V1 §12 asked for a two-week staff trial. V2 §10 groups staging, staff training, migration and live UAT in weeks 13–14. The revised direction permits an owner-approved staff trial after launch, with no automatic 14-day wait. Technical staging checks, an agreed launch scope and explicit cutover approval come before production. Staff training, role acceptance and any sign-off after launch remain open until actually performed. Optional inactive settings and providers can be configured after launch under the relevant approvals.

## Single-operator maintenance checklist

Keep `postgres.local/atlas-round93/single-operator-writer-review.json` private. Use the exact Git release and a clean checkout for the server and build manifests. Before any change, obtain Approval 1 naming the release SHA, operator, maintenance window and ticket. Reserve a window that covers source capture, media review, isolated conversion, Approval 2, import and post-import checks. The synthetic run verifies the mechanism only. Live migration duration is unknown and includes time for exception and owner review. A provisional 90-minute change window is an estimate for planning. Extend it explicitly or abort before new production writes.

1. In Vercel, identify the existing PriyoPet source frontend/API, scheduled jobs and worker runtimes. Record the prior routing, deployment revisions and writer settings in the private ticket. Stop intake or show maintenance at the existing traffic layer and verify a write route is unavailable without submitting a real order, payment or message. Inventory any interactive jobs, exports and integrations with writer credentials. Disable or drain PriyoPet-specific writers only.
2. In Atlas, open the verified project and cluster, record the cluster ID/name, SRV hostname, primary replica-set name (or `mongos`) and the `priyopet` database. Under **Database Access**, capture every database principal and cluster scope, including other pages and any custom roles. Review Atlas project access and other routes such as interactive tools where an operator could introduce a writer. Downgrade exclusively scoped PriyoPet writer identities to source-only read, or disconnect them using supported Atlas actions. Shared principals require a PriyoPet-specific change that preserves access for unrelated applications. Verify existing writing sessions have drained and the Atlas metrics/access view reflects a quiet source. If privileges, coverage or active connections cannot be confirmed with available evidence, pause and restore the authorized prior service. [Atlas database user configuration](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) [Atlas monitoring](https://www.mongodb.com/docs/atlas/monitoring-alerts/)
3. Record two ordered post-freeze observations of the complete Atlas database user inventory and writer/job state. Each observation has the displayed total, recorded users, zero active writes/writer sessions, `maintenanceEnforced: true` and affirmative coverage of the legacy API, workers, scheduled jobs, interactive writers and project access. The most recent observation must be within 30 minutes. Refresh it as downtime progresses. A change in database identities, roles, scopes, source topology, release or maintenance ticket makes the existing digest ineligible. The runner checks the reader and primary with the MongoDB connection used for extraction and rescans the original BSON and indexes. These automated checks supplement the operator's evidence. Atlas read access alone cannot enumerate every privileged project operator or attest that all external runtimes were drained.
4. Set `PRIYOPET_ATLAS_FENCE_MODE=manual-ui-single`, `PRIYOPET_ATLAS_FREEZE_APPROVED_TICKET` to the actual approved ticket and `PRIYOPET_ATLAS_APPROVED_RELEASE_SHA` to the full approved operator checkout SHA. Record the staged application SHA and operator checkout SHA in the same approval when a documentation-only commit follows the staged revision. Verify that their application code, scripts and dependency locks match. From `server/`, run `npm run atlas:direct -- describe` and `npm run atlas:direct -- capture`, then follow the digest-bound rehearsal. Use `server/.env` only if the authenticated user has exactly `read` on the source database. Never copy the connection string into the evidence. Existing two-reviewer mode still uses `manual-ui` and its existing evidence format.

The evidence contract uses the following shape. Replace illustrative values with verified observations. The `users` array contains real Atlas metadata, not database passwords or business records.

```json
{
  "mode": "manual-ui-single",
  "projectId": "<exact Atlas project ID>",
  "clusterId": "<exact Atlas cluster ID>",
  "clusterName": "<Atlas cluster name>",
  "sourceHost": "<Atlas SRV hostname>",
  "database": "priyopet",
  "ticket": "<approved maintenance ticket>",
  "operator": "<authorized operator name>",
  "releaseSha": "<approved 40-character Git SHA>",
  "freezeStartedAt": "<UTC timestamp>",
  "topology": {"kind": "replica-set", "name": "<verified set name>"},
  "observations": [
    {
      "checkedAt": "<first UTC timestamp>", "totalUsers": 1,
      "users": [{"username": "<actual source reader>", "databaseName": "admin", "roles": [{"roleName": "read", "databaseName": "priyopet"}], "scopes": [{"type": "CLUSTER", "name": "<Atlas cluster name>"}]}],
      "activeWrites": 0, "activeWriterSessions": 0, "maintenanceEnforced": true,
      "coverage": {"legacyApi": true, "backgroundWorkers": true, "scheduledJobs": true, "interactiveWriters": true, "atlasProjectAccess": true}
    },
    {
      "checkedAt": "<newer UTC timestamp>", "totalUsers": 1,
      "users": [{"username": "<actual source reader>", "databaseName": "admin", "roles": [{"roleName": "read", "databaseName": "priyopet"}], "scopes": [{"type": "CLUSTER", "name": "<Atlas cluster name>"}]}],
      "activeWrites": 0, "activeWriterSessions": 0, "maintenanceEnforced": true,
      "coverage": {"legacyApi": true, "backgroundWorkers": true, "scheduledJobs": true, "interactiveWriters": true, "atlasProjectAccess": true}
    }
  ]
}
```

Abort on an unidentified writer, live write, permission mismatch, digest drift, held reconciliation with no accepted disposition, or an expiring window. Keep the Neon writer disabled. Before any new Neon operational write, restore only the approved legacy role grants, switch the legacy intake back from maintenance and verify the previous service. After new Neon writes, retain both databases and reconcile the delta before restoring Atlas authority.

## Verified boundaries

- A read-only Neon preflight identified `priyopet-production`, project `gentle-pond-04205540`, branch `br-dark-sunset-bnlshru0`, and database `priyopet_production`. The application writer login was disabled. The production workspace remained on `0039_invoice_clinic_profile.sql`; the reviewed application requires `0042_commission_settlements.sql`. Production schema preparation is part of the separately approved final import.
- The isolated Neon staging target `priyopet_release` received migrations 0041 and 0042 and the restricted column/table grants. Shared-phone review evidence and recorded commission corrections and payouts are protected by database constraints, audited actions and role separation. Enforcement and settlements require separate owner-approved settings. Defaults leave both inactive.
- Local B2 verification used only synthetic files under a unique verification prefix in the existing private `priyopet-medical-production` bucket in `us-east-005`. It checked the private ACL, an image plus two optimized WebP renditions, private PNG and PDF uploads, exact-version integrity checks, signed download expiry, anonymous and tampered-path denial, and cleanup of all seven synthetic versions. Hosted Preview B2 verification remains pending. Keep B2 credentials server-side and configure them for Vercel Production only after approval. Legacy Cloudinary records and assets were preserved.
- PriyoPet-specific Windows task `PriyoPet-Neon-Backup-production` is disabled. Existing archives and recovery tools are retained. The owner changed the current operating scope to omit additional storage, backup scheduling and automatic retention. Neon reports a provider-managed history window of 21,600 seconds (six hours). This exposes a six-hour PostgreSQL restore window subject to provider availability and leaves private files and Atlas outside that window. No current Atlas restore capability or joint database/file recovery was verified under the revised operating model. [Neon restore window](https://neon.com/docs/postgres/backup-restore/history-window)
- SMS remains disabled. The existing configurable HTTPS bridge uses idempotency keys, signed callbacks, delivery status, opt-out suppression and the current consent and dispatch checks. The Settings Center distinguishes channel policy from configured delivery capability. After vendor selection, use an approved bridge, set its origin/token and webhook secret through secret management, complete template and delivery approval, and use the existing Super Admin channel policy and dispatch gates. WhatsApp and SMTP also remain off until provider setup and separate dispatch approval.

## Requirement assessment changes

The unchanged rows in the preceding assessment retain their prior status. These rows describe residual work at the individual requirement level and distinguish implementation from owner acceptance. The five deferred rows remain outside the current release.

| ID | Current assessment | Implementation and evidence | Remaining work or release dependency |
| --- | --- | --- | --- |
| PP-01 | Partial | Guarded PostgreSQL candidate and staging deployment path. | Live cutover and production UAT. |
| PP-02 | Partial | New review, commission and provider controls include Bengali and English presentation. | Complete screen, dynamic validation, document and notification localization review and fill remaining gaps. |
| PP-09 | Partial | New audited review, issuance and settlement mutations preserve actor and decision evidence. | Complete application-wide field and audit coverage and review access in owner UAT. |
| PP-10 | Partial | Two operational flows implemented and isolated migration prepared. | Complete the individual open P1/P2 gaps and owner UAT. |
| PP-12 | Partial | Direct no-archive conversion passed on one authorized isolated reader into PostgreSQL. Exact release, source topology and inventory checks and verified disposition evidence gate production. | Reconcile the actual frozen source, documented exceptions and exact production target under separate approvals. |
| PP-28 | Partial | Existing shared stock journal plus direct stock balance and movement reconciliation. | Complete and approve cross-channel return disposition and historical lot mapping. |
| PP-31 | Partial | Revisioned appointment messaging retained with consent checked at dispatch. | Review the complete preventive and document message catalogue and approve clinical wording. |
| PP-34 | Engineering implemented, external activation pending | HTTPS SMS bridge, verified callbacks in existing regression coverage, status and safe policy controls for each provider. | Select an SMS vendor when needed and approve credentials, templates, fallback, consent and delivery evidence under D09. |
| PP-39 | Partial | Existing scoped refresh and new commission balances as of the report end date. | Approve finance definitions and measure freshness and card coverage for each role. |
| PP-41 | Partial | Reports preserve original commission accrual and show corrections and recorded payouts separately. | Cross-channel profitability, returned-cost basis and financial recognition rules still need reconciliation and approval. |
| PP-45 | Partial | Real local B2 ACL, versioned reads, optimized images, private downloads and exact cleanup verified. | Complete legacy media reconciliation with the frozen source. Validate approved production access and clinical signature policy. Preview B2 is intentionally pending. |
| PP-48 | Deferred by operating scope change | Existing archives and recovery tools preserved. PriyoPet backup task disabled and provider history window checked. | Record owner acceptance of recovery exposure. Independent private-file/Atlas recovery and automated 30-day retention are outside the current scope. |
| PP-49 | Partial | Admin review now exposes and audits protected dependencies for an erasure request. Linked identities, pet and billing history, active identity reviews and unsettled message delivery hold automated contact minimization. Staff realm and registry permissions apply. | Broader sensitive or linked-account export and erasure require a field-level release and retention decision under D10. |
| PP-51 | Engineering implemented, owner activation pending | `0041_shared_client_phone.sql`, `sharedClientPhone.ts`, and `SharedPhoneReviews.tsx` provide an audited two-person, stale-state-checked, single-use approval. Local service and HTTP regressions exercised consent isolation and concurrent use. | Approve D03 and the operator workflow before enforcing limits. |
| PP-61 | Partial | Existing refunds and reversals retained. New commission payouts are recorded evidence and use an independent ledger. | Complete return/credit parity and stock re-entry disposition after approved policy fixtures. |
| PP-65 | Engineering implemented, owner activation pending | `0042_commission_settlements.sql`, `commissionSettlements.ts`, `CommissionSettlements.tsx` preserve original accruals and require independent approval to append a correction or a recorded payout. No money moves. | Approve D21 valuation basis, evidence policy and settlement posting before enabling it. |
| PP-66 | Partial | Staging schema and grant checks, runtime write guard, source digest and local storage verification. Scheduled work releases its lease before publishing successful completion. | Complete monitored escalation and owner-operated recovery exercises within the revised recovery scope. |
| PP-67 | Partial | OpenAPI describes operating policy, commission settlements, shared-phone approval and erasure disposition. Runtime Zod 4 schemas feed the published contract and the essential conditional schema assertions pass. | Finish full role/flag and negative error coverage and owner access review. |
| PP-68 | Partial | Operator checklist and reproducible migration commands below. | Complete account ownership transfer, license review and independent walkthrough under D23. |

## Verification

The first isolated direct rehearsal correctly blocked a synthetic product missing a current price. The updated single-operator rehearsal verified a real local MongoDB reader and primary, captured eight synthetic collections with no data archive, and imported two accounts, their hashes, one paid order, a SKU with 12 units, two stock journal rows and one campaign appointment with its slot. Replay added no duplicate records. Financial, line, campaign, stock and password-hash difference counts were all zero. Tests also reject role changes, altered source bytes, stale observations, mismatched topology or revision and incomplete exception dispositions. Production records and media remain pending the separately authorized freeze.

Both protected BePro staging projects and both protected read-only candidate aliases point to application revision `77a1dd9e4bd6500235042374d76150ddf5a4e80e` on `feature/priyopet-crm-upgrade`. Chromium verified the correct dashboard for Super Admin, Administrator, Doctor, Receptionist, Manager and Customer. Administrator MFA, an authenticated reload of the seven-step Setup Wizard and inactive commission and shared-phone controls passed. The candidate returned 302 to anonymous requests, 200 for authenticated readiness, and 503 `RELEASE_READ_ONLY` on a write request. The public `www` site returned HTTPS 200, the apex returned 307, and GitHub `main` resolved to its recorded baseline `33bfc62f`.

| Protected release slot | Vercel deployment |
| --- | --- |
| Staging frontend | `dpl_G43CYT73Nb9ccowWsoGyy66AR8Tc` |
| Staging backend | `dpl_7qiDdWVEu5i5qhMibVfrVSsEfUmM` |
| Candidate frontend | `dpl_2QG5yHdVuLmEE2ULLpbc9M9jXMJ9` |
| Candidate backend | `dpl_7pNvzVKbMazMFQ4Soqq6RjiZjVc4` |

The previous release resolved five critical dependency entries. This update moves both apps to Zod 4.6.7, uses its OpenAPI input conversion and preserves translated form errors and the prior discriminated-union wire schema. The backend pins fixed `unzipper`, `uuid` and `qs` versions. The frontend pins the patched Tailwind parser dependency. Both production lockfiles report zero findings from `npm audit --omit=dev`. This command excludes development-only dependencies. [npm audit](https://docs.npmjs.com/cli/commands/npm-audit/) [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) [Unzipper advisory](https://github.com/advisories/GHSA-2756-j7rr-9464)

Frontend and backend TypeScript and production builds passed. Changed release code and migration tooling passed targeted lint and whitespace checks. The staged diff passed the secret scan. Existing Mongoose `new` options emit deprecation warnings. The frontend build still warns about two large chunks and upstream annotations.

Final automated suites produced 438 passing checks with zero failures. Earlier release runs identified an API schema representation change, a worker lease response race and a test fixture lookup that exceeded the first page after repeated runs. The corrected release suite passed with the original assertions intact and a run-specific doctor search.

| Suite | Passed |
| --- | ---: |
| Legacy backend | 130 |
| PostgreSQL | 185 |
| Release and workspace | 74 |
| Frontend | 43 |
| Preview proxy | 6 |

The same-origin protected staging browser passed 20 API workflow checks. These covered appointment and consultation access, separate customer and staff realms, administrator policy and reverted synthetic editorial changes, manager reporting and pharmacy data, customer order/PDF ownership, session rotation and logout. A separate Chromium UI run verified all six sign-ins. Local B2 checks passed with the final dependency set and removed all seven generated object versions. A read-only hosted staging check confirmed migrations 0040–0042 and restricted runtime grants.

## Production approvals and operator sequence

1. **Atlas maintenance and verified freeze.** Obtain explicit approval for the actual window and follow the single-operator checklist. Before `capture`, set `PRIYOPET_ATLAS_READ_APPROVED=priyopet`. The command reads the existing Atlas connection without printing it. It writes only restricted digest and exception evidence, checks exact ordered BSON and collection/index metadata, and rejects unknown collections and excessive dataset size. Any source drift, including provider-driven TTL expiry, invalidates the digest. Resolve the cause during the approved window and repeat evidence capture and review before proceeding.
2. **Final migration.** Run digest-bound `media <review>` to review asset ownership without uploading. Start a dedicated `test` instance on a loopback port from 55437 to 55489 with `server/postgres/local.ps1`. Set `POSTGRES_TEST_DATABASE_URL` to its isolated role and run `npm run atlas:direct -- prepare-rehearsal` from `server/`. Use `PRIYOPET_ATLAS_DIRECT_REHEARSAL_APPROVED_SHA256` and run `rehearse <review> --preserve-source-media` to reconcile the frozen source before a B2 write. Present the restricted exceptions and obtain explicit Approval 2 tied to the digest and verified Neon target. If approval includes copying eligible media, run `media <review> --copy` under the matching digest. Rehearse the approved, exact-version B2 map on a fresh isolated target using `rehearse <review>` without the media-preservation flag. Record compatible dispositions for every retained orphan cart, inventory hold and unmatched image URL using `npm run atlas:rehearse -- record-dispositions <review>`. The final import rejects incomplete dispositions and unexplained reconciliation differences. Apply production schemas and exact grants inside Approval 2. Run `migrate <review> --apply` with `PRIYOPET_ATLAS_DIRECT_CUTOVER_APPROVED_SHA256`. It rechecks source and target and persists an idempotent checkpoint. Reconcile counts, identifiers and password hashes, line and payment totals, inventory and journal, campaigns, retained exceptions, and B2 versions. Keep the production application writer disabled while reconciling.
3. **Production writer and domain.** After reconciliation and agreement on the launch scope, obtain a separate approval for the named production operator, MFA and recovery walkthrough, backend-only Production storage settings, writer activation and domain switch. Preserve the previous DNS/alias and routes in the operational checklist. Before writes, rollback means retaining Atlas as authority and restoring the authorized legacy write permissions under operator review. After live writes, hold both writers while reconciling the post-cutover delta. Preserve unsupported PostgreSQL records and use an approved forward fix or a reviewed reverse mapping before restoring MongoDB authority. Do not switch back while those writes are unaccounted for. External payments and communications retain their separate approvals.

## Owner setup after the approved switch

Use `/admin/workspace?view=settings&section=setup` to review clinic identity, website branding, services, delivery and the published merchant details from the approved settings. The staff workspace manages staff roles and doctor profiles. The calendar manages working schedules. Use the operating policies, medical-file policy, commission and appointment-message panels for their respective settings. The payments and billing views show recorded transactions and authorized corrections. Sensitive workflows remain disabled until the corresponding approval and operator configuration are present. Staff role acceptance sign-off remains separate from deployment.

After Approval 3, enter the existing B2 endpoint and credentials in the BePro **backend Production environment** through secret management. The allow-listed values are provider `b2`, bucket `priyopet-medical-production`, region `us-east-005` and `https://s3.us-east-005.backblazeb2.com`. The credentials are `PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY` and `PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY`. Enable only the approved storage features and test a private signed object from the approved release. Vercel metadata confirms the BePro projects are protected, track `main` for Production, have auto-assignment disabled and currently have neither live PriyoPet domain nor production storage variables assigned. The public `www` route still returns HTTPS 200 and the apex redirects. Transfer the domains only after the explicit traffic-switch approval, preserve the existing routing for rollback, and verify the apex-to-`www` redirect and TLS from outside Vercel. [Vercel domain and redirect configuration](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting)
