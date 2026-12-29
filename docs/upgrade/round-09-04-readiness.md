# Round 9.4 readiness

MongoDB Atlas remains the live system of record. The production Neon application writer remains fenced. The final snapshot, production import and change to public routing require separate explicit approval.

## Settings Center

Open `/admin/workspace?view=settings` as an administrator or superadmin. Use `&section=setup` for the onboarding wizard, `&section=website` to publish the clinic profile and `&section=payments` for superadmin merchant settings. The wizard saves a revisioned setup record and links to the existing staff, permission, delivery charge, stock policy, file policy, campaign and operational settings. Completing the wizard records the review of initial setup. Financial, clinical and provider activation gates remain independent.

The saved clinic profile supplies public branding, phone, address and opening hours in the main navigation, footer and contact section when published. Blank optional fields retain the established fallback. Shop and campaign settings support inherited instructions, disablement and manual bKash instructions. A new QR requires an available, attested public asset and operator confirmation. A merchant change cannot reuse its previous QR. New transactions respect disabled settings. Order, invoice and payment history retain their original snapshots. The workspace API uses optimistic revision checks, financial write authorization and audit records.

## Media and archive evidence

- The existing `priyopet-medical-production` bucket in `us-east-005` has an owner-only ACL. A disposable synthetic test proved anonymous access denial, byte-for-byte signed download and cleanup of the test version. The link was signed for 45 seconds.
- The restored, digest-matched Atlas rehearsal contained 73 records in 12 collections. Eleven of 14 image references belonged to the configured Cloudinary account. Both optimized WebP renditions of each of the 11 images passed the Backblaze read-back checksum. They use 1,250,928 bytes. The three remaining references point outside the Cloudinary delivery host. They retain their source URLs and require an authorized source or replacement. No Cloudinary objects were modified.
- `server/scripts/atlas-backup.ts` supports `inspect-b2-images` and `copy-b2-images` on a verified encrypted archive. It writes its private mapping and exception evidence into the restricted restore directory. Save the map with the archive and record its SHA-256. The converter reads a selected review through `PRIYOPET_ATLAS_B2_REVIEW` and `PRIYOPET_ATLAS_B2_MAP_SHA256`, checks archive binding and destination bytes, and applies the verified mappings in the existing image positions. Historical order image snapshots retain their original values. The hosted migration checkpoint binds the selected image map for replay.
- The live public image route serves available attested public catalogue records only. The private attachment adapter uses a separate prefix and authorizes a signed request through the existing medical record routes. Set `PRIYOPET_B2_PUBLIC_IMAGES_APPROVED`, `PRIYOPET_PRIVATE_UPLOADS_APPROVED` and `PRIYOPET_SQL_PRIVATE_OBJECTS_APPROVED` only for the approved production configuration. `server/.env`, bucket keys, private media maps and archives stay outside Git and hosted Preview/candidate deployments.
- `node --import tsx scripts/b2-media-check.ts inspect` from `server` reports retained object versions when available. It warns at 8 GB and flags incomplete listings for review against the 10 GB allowance. The reporting command has no write side effects.

## Remaining requirement work

The tracker keeps 86 requirement and acceptance IDs, 12 baseline protections and 24 decision records. The latest classification remains 38 implemented awaiting verification, 17 partially implemented, 14 awaiting broader verification, 6 awaiting external configuration, 6 awaiting owner decisions and 5 future scope. Settings and B2 evidence contribute to PP-01, PP-02, PP-12, PP-45, PP-66 and PP-67. This evidence does not close their wider acceptance criteria.

| Area | Remaining work |
| --- | --- |
| Media | Category, campaign and general website asset editors and explicit media classes. Historical order display still uses historical image URLs. Review abandoned upload retention, verify hosted private clinical read/write and isolated recovery, and verify the three unresolved external references. |
| Admin and UX | Complete role-level, responsive bilingual coverage and connect the remaining business policy controls and reporting actions. Initial setup links to existing policy controls where they exist. |
| Clinical and finance | Owner-approved dosage and disposition policies, audited discounts, taxes, refund rules, cash close and commission definitions. Existing evidence and financial history remain preserved. |
| Communications and operations | Approved providers and recipients, recorded consent and delivery acceptance, accountable recovery operators, and restore verification for protected database and file backups. Independent cloud backup activation remains deferred. |

## Approved launch sequence

1. Review this release on the protected BePro staging and read-only candidate. Verify the reviewed Git SHA, candidate writer denial, the named release and recovery operators, owner onboarding, the required policy approvals and example documents. Confirm the three external media references and any historical exceptions requiring owner disposition.
2. Keep Atlas live until the owner approves a maintenance window and writer freeze. Record the reversible Atlas roles and jobs configuration, verify the manual writer inventory independently and drain the production writers. Run `verify-fence` and `final-backup` under the [manual Atlas procedure](round-09-03-03-readiness.md#manual-writer-freeze-gate-for-a-later-approved-window).
3. Restore and verify the final encrypted snapshot. Re-run `copy-b2-images` for that exact final archive and review counts, B2 maps, external references and historical dispositions. Keep the old Cloudinary assets and the previous site available. A rehearsal archive and its media map cannot authorize the final import.
4. With separate approval bound to the final archive digest, run the guarded `restore-and-migrate <final-archive> --apply`. Confirm the dedicated Neon project `gentle-pond-04205540`, tier, database `priyopet_production` and fenced writer. Validate data counts, payment and stock totals, image positions, backup restores and authentication ownership. Record and resolve authorized dispositions through the guarded workflow.
5. Obtain separate live switch approval. Configure only the approved runtime and feature settings, onboard the named superadmin with MFA and recovery evidence, then enable the dedicated Neon writer and route the live application. Keep outbound messaging and real payment activation independently gated.
6. Before the switch, rollback restores the recorded Atlas assignments and keeps the Neon writer fenced. After accepting post-switch writes, stop both writers and reconcile the Neon changes before restoring traffic to Atlas. Preserve the migration checkpoint and both archives.

## Verification checkpoint

Private bucket, source archive and media read-back verified. The isolated SQL rehearsal registered and replaced 11 product image positions, then replayed without another change. It matched 13 products, 14 SKUs, 1,302 units, one historical order, 45 appointments and four password hashes. Payment, order line, campaign and inventory checks matched. The review remains open for four orphaned carts, an unresolved inventory hold and three external catalogue image references. The source evidence still records all 14 originally unconfirmed references.

The release suite passed 59 tests, the frontend passed 41 and the preview proxy passed six. Backend and frontend production builds and TypeScript checks passed. Full MongoDB and PostgreSQL parity regression and protected hosted verification remain in progress. The protected release and the live production environment are separate acceptance targets.
