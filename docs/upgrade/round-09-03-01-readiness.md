# Round 9.3.1 readiness

The owner confirmed zero repository webhooks and previously confirmed that both legacy personal Vercel Git connections were disconnected. GitHub reports zero workflows and the HTTPS push dry run targeted only `feature/priyopet-crm-upgrade`. The BePro projects still use `main` as their production branch. Their Git build rules allow Preview only on the exact development branch. The live domain and Atlas writer remain outside the staging release.

| Status across 86 tracked requirements and gates | Before | After |
| --- | ---: | ---: |
| Implemented, awaiting verification | 37 | 38 |
| Partially implemented | 22 | 17 |
| Awaiting verification | 12 | 14 |
| Awaiting owner decision | 5 | 6 |
| Awaiting external configuration | 5 | 6 |
| Future scope | 5 | 5 |

PP-09, PP-14, PP-22, PP-37 and PP-46 moved out of partial implementation. The tracker records the implementation evidence and remaining approval, setup or verification for each. All 12 baseline protections and 24 parent owner decisions retain their IDs.

## Deployment and verification

| Environment | Verified application commit | Deployment IDs |
| --- | --- | --- |
| [Protected staging](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) | `48cc32896492cde296b78b4d31a13fa8c5c44e75` | Frontend `dpl_58L8DT7vTXX28ncZHNMZnGD345m5` and backend `dpl_ATobz6QvyjzwtNByzddzaRsCUib6` |
| [Read-only candidate](https://priyopet-frontend-candidate-bepros-projects.vercel.app/) | `48cc32896492cde296b78b4d31a13fa8c5c44e75` | Frontend `dpl_E9dXxCmrYFvpar1qw7p46MpygsEP` and backend `dpl_4UAqTiw7uEKMrMuXpH6EmqRAAG6Q` |

The staging schema has the two additive audit and prescription migrations. Production retains the previously prepared schema and stopped at a read-only preflight. The preflight verified the exact Neon endpoint and direct TLS connection. It reported the newer release schema and PostgreSQL writer fence as pending. The Vercel production-target builds used deployment-specific aliases with protection. The live site's homepage, shop and legacy API health returned HTTP 200. [Vercel routing](https://vercel.com/docs/routing/rewrites)

The expanded hosted smoke found that rewrite captures caused the strict financial report validator to reject a legitimate date range. The final deployment strips only captures that mirror the request path. Tests verify that unexpected client fields and genuine report parameters survive. Fifteen hosted checks covered all six roles, including MFA, operational health, financial reports, a persisted consultation, CRM, invoice queues, pharmacy, purchasing and role denial. The customer scenario included persistent language changes, cart, order history, PDF access, cookie rotation and logout. Hosted workflow coverage used synthetic staging data. Stock posting, dispensing, refunds and provider delivery ran in isolated or mocked regression fixtures where applicable, with no production activation. The final candidate returned HTTP 302 to anonymous frontend and backend requests, HTTP 200 for authenticated same-origin readiness, and HTTP 503 `RELEASE_READ_ONLY` for registration.

The updated frontend passed 41 regression tests, the release/workspace suites passed 46 and the rewrite proxy tests passed six. TypeScript and both builds passed. The disposable PostgreSQL rehearsal proved that a dry run leaves the target untouched, an unfenced writer blocks import, the archive identity is pinned, and replay leaves one customer with zero sessions and outbound jobs. The Atlas database-user inspection method still requires the owner's approved project-read credentials at the actual freeze. [MongoDB Atlas database-user listing](https://www.mongodb.com/docs/api/doc/atlas-admin-api-v2/2025-02-19/operation/operation-listgroupdatabaseusers)

## Implementation evidence and remaining requirements

| Requirement | Round 9.3.1 evidence | Remaining dependency |
| --- | --- | --- |
| PP-01 | Protected two-project application with six hosted role sessions. | Full existing-platform parity and approved release acceptance. |
| PP-02 | Customer language synchronization and bilingual checkout failures. Dashboard refresh and outage states are bilingual. | Owner terminology review across remaining English-only API text, screens, documents and provider templates. |
| PP-09 | Redacted transition audit for CRM, appointment, consent, return and role/configuration records. Tests cover actor attribution and append-only evidence. | Production audit grants, retention and permitted access under D10. |
| PP-10 | Existing CRM and clinic flows plus the latest audit, archives and operational reporting. | Owner-approved staged P1/P2 acceptance under D13. The cross-module availability still depends on the entries below. |
| PP-12 | Shared converter, read-only Atlas fence check, exact encrypted archive binding and transactional Neon checkpoint. | D14 disposition, real Atlas control-plane proof, final import and approved release. |
| PP-14 | Staff-scoped photo support, signed access and 5 MiB direct upload with checksums. | Approved private bucket and hosted maximum-size and recovery verification. |
| PP-22 | New prescriptions retain an integrity-checked, immutable issued PDF. Authorized print and sharing use the same artifact. Existing issued records retain their supported rendering path. | D11/D22b controlled print and QR acceptance, plus private delivery approval. |
| PP-28 | Deduplicated stock journal, FEFO, receipts and approved dispositions. | D05/D20 determine exceptional returns, lot identity and supported stock effects. |
| PP-31 | Reminder jobs, consent-checked delivery and provider adapters. | D04/D09 approve timing, templates and provider activation. Provider sandbox evidence remains open. |
| PP-34 | Existing idempotent private delivery queue. Issued prescription attachments use the stored PDF. | D09/D11 approve recipients, channels and templates. Verify recovery after representative provider outages. |
| PP-37 | Session-scoped refresh covers visible panels and surfaces offline, refresh failure and dashboard data time. | D02/D12/D13 confirm role cards and measure two-user freshness under the accepted load. |
| PP-39 | Calendar, operational and financial displays use role-scoped PostgreSQL queries. | D06/D12/D19 agree recognition and drawer definitions. Reconcile accepted Dhaka fixtures. |
| PP-41 | Existing product and SKU report formats preserve known costs, claims and paid cancellation state. | D06/D18/D21 approve discounts, returns and cost/reporting allocation. |
| PP-45 | Existing bilingual print assets, protected hosted releases and encrypted restore evidence. | D08/D11/D23 approve operational and print acceptance. |
| PP-46 | Both privileged hosted identities required MFA. Hosted checks also confirmed Secure, HttpOnly realm-specific cookies and customer refresh rotation. | Named production owner onboarding and approved recovery procedure D02/D22a. |
| PP-48 | Encrypted Atlas and empty Neon database restores are verified. Snapshot, private-file and retention tooling exists. | Authorized independent storage, daily schedule, coordinated object/database restore and 30-day policy. |
| PP-49 | Existing contact export and gated minimization plus redacted client review audit. | D10 approve expanded disclosure, erasure and retention for medical and financial records. |
| PP-51 | Normalized duplicate warnings, separate link/merge review and redacted audit evidence. | D03 decides how exclusive and shared household phone numbers coexist. Historical source identities remain separate. |
| PP-61 | Existing separate physical return, paid cancellation and financial posting models, with audit evidence for transitions. | D18/D20 decide eligibility, independent financial approval and safe stock disposition. |
| PP-65 | Existing frozen rates and commission basis supported by management reports. | D12/D21 approve corrections, payout and acceptance fixtures. |
| PP-66 | Release visibility, guarded encrypted backups and existing operational queue dashboard. | Approved alert destination, worker and storage configuration and hosted incident exercises. |
| PP-67 | Existing route inventory and explicit request/response coverage provide the handover basis. | Complete catalogue coverage, verify the hosted conditional routes and obtain D23 handover acceptance. |

## Archive findings and recommended dispositions

- Four archived carts refer to four distinct customer IDs absent from the verified snapshot. Keep the cart rows in the encrypted archive and preserve restricted review references. Require independent customer evidence before adopting any cart into an active account. The source snapshot alone cannot establish why those references became orphaned.
- One historical order's SKU maps to the catalogue, but no per-line deduction evidence was found. The archive contains no `stockmovements` collection. Keep the order, payment and SKU opening balances. Retain the order inventory hold and require receipts or independent stock evidence before a corrective effect.
- Fourteen ordered image URLs lack a paired provider registration in the snapshot. Retain their URLs and order, review the protected mappings against provider inventory, and leave cleanup authorization off until ownership is proven.

## Final migration tooling

Use the guarded `atlas:rehearse` commands from `server`. `production-preflight` validates the exact new Neon project, branch, direct endpoint, TLS, migrator and release schema using a read-only connection. `verify-fence` checks all Atlas database-user pages and rejects unknown or writable roles on the source cluster. The installed Atlas CLI profile needs project-read access. `final-backup` needs its own explicit approval, a confirmed writer freeze and age recipient. It uses the existing Atlas URI as a reader and compares the source content before and after the encrypted dump.

`restore-and-migrate <archive>` restores into an isolated MongoDB process and plans against Neon without writes. A future `--apply` needs approval bound to the final archive SHA-256. It checks that the PostgreSQL application writer cannot log in and has no active connections, reconfirms source identity and frozen contents, binds the empty database to the archive under an advisory lock, and replays the same conversion if interrupted. Financial, stock, campaign and credential reconciliation runs before the checkpoint becomes ready. Review holds remain durable and prevent a ready result. The restricted report records only the needed identifiers and review details. The current round leaves both the Atlas writer and Neon application runtime configuration in place.

Before actual freeze, record every old API instance, integration, Atlas trigger and worker, then drain them. Replace source-cluster application writers with read-only grants and verify propagation and zero remaining Atlas write-capable database principals. Use distinct source-cluster account identities. Unrelated clusters, shared principals and elevated roles require operator review. The isolated rehearsal revoked writes through already connected MongoDB application clients and restored the original grants. Restoring old Atlas write capability after new PostgreSQL writes requires freezing both ends and reconciling post-cutover database and file activity first.

## Owner decisions and configuration questionnaire

1. Who will operate Atlas and Neon cutover, and who can review missing customer/stock evidence and approve quarantine under D08/D14? Supply project-read Atlas CLI access and the confirmed project and cluster IDs through the approved secure channel.
2. Who is the named production administrator and who will verify recovery requests? Approve MFA enrollment and recovery under D02/D22a. Approve confidential PDF audiences, object limits, QR and retention under D10/D11/D22b.
3. Which approved private object store, separate encrypted backup store and alert destination should operators use? Confirm policies, operators, RPO/RTO and retention under D08/D10/D23. Supply credentials privately.
4. Confirm shared-phone, linking, merge and data request disposition under D03/D10. Confirm clinical scheduling, reminders, alerts, consent, dosing and substitutions under D04/D15–D17.
5. Confirm SKU units, lots, stock thresholds, invoice recognition, tenders, refunds, drawers, return disposition and commission policies under D05–D07/D18–D21.
6. Confirm Meta, SMTP and local SMS providers, templates, fallback and consent policies under D09. Supply sandbox and production configuration separately through the approved channel.
7. Confirm the workspaces, translation and printed samples, acceptance thresholds, staff trial and handover artifacts under D11–D13/D23.

Final cutover remains gated on these decisions, reconciliation, verified hosted operational configuration and an explicit release approval.
