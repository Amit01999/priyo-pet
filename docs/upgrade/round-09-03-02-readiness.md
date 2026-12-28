# PriyoPet Round 9.3.2 readiness

## Changes

- Clinic identity, contact details and bilingual document branding now have an administrator-only, revision-checked settings form. PDF rendering uses the stored settings. Issued prescriptions keep their archived bytes and newly issued invoices keep their branding snapshot. Migration `0039_invoice_clinic_profile.sql` adds a nullable snapshot and leaves historical rows intact.
- Medical storage can use the Backblaze B2 S3 API. Each release profile requires its own private bucket. Upload validation checks authorized file class, size, content type and SHA-256 before completion. Completed uploads have a durable private attachment and a database copy. The API consumes the existing authorized grant before issuing a signed GET URL with a 45-second lifetime. Existing private proxy reads and public Cloudinary images remain available. Documents with unknown approved limits stay disabled until an administrator sets an explicit policy. Pet photographs retain the existing 5 MB, JPEG or PNG policy.
- Customers can download a paginated shop account summary from their own authenticated profile. The export excludes private clinic data, payment evidence, free-text fields and unrelated customers. The separately reviewed clinic data-release workflow remains available.
- Commission reports can group by the original service, stored rate and effective date, with the same filters in JSON, CSV and PDF. Reporting continues to use the recorded commission basis. The operational API and settings UI surface redacted backup, restore and recovery signals.
- Migration evidence records proposed dispositions for the four orphan carts, historical inventory hold and 14 unpaired image references. The operator can validate an exact proposed case set and record a decision with an archive checksum, ticket, timestamp and approving identity. `atlas:rehearse record-dispositions` writes protected local evidence. Existing migration guards, orphan-customer holds and inventory holds remain in force. The historical order, opening quantities, original image URLs and their order are preserved.
- The restricted Neon backup command now supports `npm run pg:neon-backup -- schedule-local` from `server/`. Run it from one approved workstation or runner using the established profile-specific read-only credentials, executable paths, age recipient and protected archive path. Schedule at least daily and alert on failures. It uses an advisory transaction lock and reuses a same-day archive only after checking its recorded size and checksum. It does not upload anything or prune archives. Use `capture-local` for a forced new snapshot before a change. Daily scheduling, independent storage and monthly recovery verification remain operational obligations.
- OpenAPI adds explicit contracts for clinic and medical settings, customer export and the signed or binary file response. Legacy endpoint coverage continues to be tracked separately.

## Requirement status

The 86 requirement and acceptance IDs, 12 baseline protections and 24 owner decision records retain their definitions. Before and after this increment, 38 are implemented and awaiting verification, 17 are partially implemented, 14 are awaiting verification, six are awaiting external configuration, six are awaiting owner decisions and five are future scope. The new evidence covers individual controls. The remaining end-to-end criteria keep the following items partial.

| ID | Remaining engineering or release dependency |
| --- | --- |
| PP-01 | Complete route and screen parity, source reconciliation and owner acceptance of the combined shop and clinic journey. |
| PP-02 | Localize remaining storefront, admin and provider copy and complete bilingual document and owner review. |
| PP-10 | Complete cross-module parity and P1/P2 owner acceptance. |
| PP-12 | Obtain Atlas control-plane evidence and approved source exception decisions. Reconcile the final archive after a separately authorized freeze. |
| PP-28 | Resolve held historical stock through documented evidence and approved disposition. Complete acceptance of live stock correction and re-entry. |
| PP-31 | Configure approved delivery providers and preventive care timing, then verify dispatch, opt-out and retry. |
| PP-34 | Approve escalation recipients and timing, configure providers and verify failed-delivery recovery. |
| PP-39 | Approve recognition, close and balance definitions and reconcile the cross-channel report against an accepted ledger fixture. |
| PP-41 | Approve correction and return definitions, reconcile product and SKU profitability and exercise cross-channel acceptance. |
| PP-45 | Configure private B2 storage, exercise live bucket policy with synthetic uploads and approve templates and printing. |
| PP-48 | Enable independent encrypted retention at the owner's direction, prove private file and database recovery and complete the retention and restore runbook. |
| PP-49 | Approve broader medical disclosure, erasure, retention and release authority. The self-service summary covers shop data. |
| PP-51 | Approve shared family phone exceptions and the duplicate warning versus block policy. Keep existing historical records distinct. |
| PP-61 | Approve and exercise stock re-entry, cross-channel credits and eligible financial corrections. Keep paid cancellation distinct from refund. |
| PP-65 | Approve commission recognition, correction and payment authority. Verify payout reconciliation using the preserved rates. |
| PP-66 | Configure independent monitoring, alert routing, operational ownership and recovery escalation. |
| PP-67 | Complete strict DTO parity for remaining legacy and workspace routes and obtain consumer acceptance. |

## Configuration and decisions still required

1. **Private files.** Provide separate bucket-scoped application credentials for `priyopet-medical-staging` and `priyopet-medical-production`, the bucket regions and their canonical Backblaze S3 endpoints. Keep buckets private. Allow the matching application origins for signed PUT and GET with `content-type` and `x-amz-meta-sha256` on uploads. Configure expiration for `temporary-uploads/` only. Use `PRIYOPET_PRIVATE_UPLOAD_PROVIDER=b2`, `PRIYOPET_PRIVATE_UPLOAD_{BUCKET,REGION,ENDPOINT,ACCESS_KEY,SECRET_KEY}` and the existing upload and mirror approval flags. Enable staging first. Have the clinic approve each medical class's MIME types and byte limit.
2. **Migration.** Provide Atlas project-scoped Project Read Only access for reading the cluster and database-user configuration, the Atlas project ID, exact source cluster name and approved source SRV hostname. Use the existing separately scoped database backup reader for the archive. Review the restricted exception evidence with the recommended quarantine and inventory hold in place. Approve Atlas writer changes only as part of a separate cutover authorization.
3. **Owner access.** Name the real administrator and their verified work email before first-account provisioning. The existing provisioning tool requires an approved production system, an empty administrator set and a restricted credential handoff. Require TOTP enrollment and independently recorded recovery authorization. Confirm how imported privileged accounts will be reviewed before any owner enrollment. No synthetic production administrator was created.
4. **Clinic and financial policies.** Confirm clinic identity and copy, reminder schedules, shared family phone treatment, correction and return disposition, revenue recognition, commission adjustments and retention. Start from the existing approved-only controls. Keep unsettled stock, quote changes, corrections and external dispatch gated while definitions are open.
5. **Operations.** Name the person responsible for daily backup and monthly recovery evidence. Decide when to activate independent encrypted retention and choose a destination separate from the source database. Provide approved messaging test credentials and recipients only if those channels are to be exercised.

### Production cutover gates

MongoDB Atlas remains authoritative. Final import, source writer fence, unresolved exception approvals, named administrator onboarding, independent recovery acceptance, operational handoff, hosted business acceptance and a separately authorized release remain required. No DNS or live domain change is part of this round.

## Verification and release evidence

The release regression suite passed 52 tests, the frontend suite passed 41 tests and the proxy suite passed six tests. Frontend, backend and foundation TypeScript checks and both production builds passed. The frontend build reported outdated Browserslist data and two large minified chunks. Synthetic B2 signing and byte validation were tested without uploading external files. The release diff passed the secret scan and whitespace check.

Staging applied its guarded workspace chain. The dedicated Neon production project `gentle-pond-04205540` advanced to workspace migration 39, with 132 application tables, zero accounts, clients or orders and the PostgreSQL runtime writer login disabled. The new encrypted local archive passed checksum, archive inspection and a fresh loopback restore with the same migration and table counts. The scheduler recognized the valid archive for the same Dhaka day. Backblaze activation in both profiles awaits separate owner-managed credentials.

The reviewed application commit is `8b3812a6095e36e8d6a2ec5cd50f7fb720547014` on `feature/priyopet-crm-upgrade`. The live homepage, shop and documented legacy API health endpoint each returned HTTP 200. GitHub `main` remains at `33bfc62f17ad69dcfafaba272405e27c349d9ff6`.

| Protected release | Frontend deployment | Backend deployment |
| --- | --- | --- |
| [Staging](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) | `dpl_57cADydKaFesNB4ufGWBXXNJCwkC` | `dpl_3wCpfaoEQ2EVGDWX5qX7Q1a39mHc` |
| [Read-only production candidate](https://priyopet-frontend-candidate-bepros-projects.vercel.app/) | `dpl_9PTYYMWAtnq4aVMmGGE9Jnk7BsmZ` | `dpl_bLJUWM5rYKcH6qGgAnXek3QqTnwq` |

All four Vercel builds reached READY and the protected aliases resolve to the reviewed commit. The staging runtime uses its isolated Neon test data. The candidate still uses a separate restricted reader on the commissioned production database and has no live domain assignment.

The browser passed 17 hosted staging checks across superadmin, administrator, doctor, receptionist, manager and customer. The check covered same-origin PostgreSQL readiness, staff MFA and realm isolation, the new clinic and medical settings reads, financial and pharmacy reporting, a persisted consultation, customer shop export, order ownership, document access, refresh and logout. The read-only candidate returned HTTP 302 for anonymous frontend and backend requests, HTTP 200 for signed-in readiness and HTTP 503 `RELEASE_READ_ONLY` for a write probe. Those checks used synthetic staging accounts and the empty production candidate.

[Implementation tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md) · [Previous readiness report](round-09-03-01-readiness.md)
