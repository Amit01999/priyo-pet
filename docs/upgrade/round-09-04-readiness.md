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

The tracker keeps 86 requirement and acceptance IDs, 12 baseline protections and 24 decision records. The current classification is 38 `IMPLEMENTED — UNVERIFIED`, 17 `PARTIALLY IMPLEMENTED`, 14 `AWAITING VERIFICATION`, 6 `AWAITING EXTERNAL CONFIGURATION`, 6 `AWAITING OWNER DECISION` and 5 `FUTURE SCOPE`. Settings and B2 evidence contribute to PP-01, PP-02, PP-12, PP-45, PP-66 and PP-67. Their wider acceptance criteria remain open.

| Area | Remaining work |
| --- | --- |
| Media | Category, campaign and general website asset editors and explicit media classes. Historical order display still uses historical image URLs. Review abandoned upload retention, verify hosted private clinical read/write and isolated recovery, and verify the three unresolved external references. |
| Admin and UX | Complete role-level, responsive bilingual coverage and connect the remaining business policy controls and reporting actions. Initial setup links to existing policy controls where they exist. |
| Clinical and finance | Owner-approved dosage and disposition policies, audited discounts, taxes, refund rules, cash close and commission definitions. Existing evidence and financial history remain preserved. |
| Communications and operations | Approved providers and recipients, recorded consent and delivery acceptance, accountable recovery operators, and restore verification for protected database and file backups. Independent cloud backup activation remains deferred. |

### Owner and external gates

- Confirm the published clinic hours and contacts, owner dashboard review, and business workflow acceptance under D01 and D12–D14. Record the named source-freeze reviewer, production onboarding owner and recovery approver.
- Confirm stock conversion and lot policy, financial recognition, tender and reference handling, refund authority, drawer closing, return disposition and commission rules under D05–D07 and D18–D21. Configure only approved merchant payment instructions.
- Approve clinical policy and document/QR privacy under D10–D11, D15–D17 and D22b. The veterinarian supplies dosage decisions. The operator records independent staff account recovery under D02 and D22a.
- The Backblaze key already supplied is available locally. Approved hosted configuration still needs the restricted key, scoped CORS for direct uploads where enabled, and clinical file acceptance. D08–D10 and D23 also cover protected backup recovery, communications consent and credential handoff. Meta, SMS and SMTP activation depend on approved provider accounts, settings, templates and recipients. See the [owner decision register](phase-03a-v2/09-owner-decisions.md).

## Approved launch sequence

1. Review this release on the protected BePro staging and read-only candidate. Verify the reviewed Git SHA, candidate writer denial, the named release and recovery operators, owner onboarding, the required policy approvals and example documents. Confirm the three external media references and any historical exceptions requiring owner disposition.
2. Keep Atlas live until the owner approves a maintenance window and writer freeze. Record the reversible Atlas roles and jobs configuration, verify the manual writer inventory independently and drain the production writers. Run `verify-fence` and `final-backup` under the [manual Atlas procedure](round-09-03-03-readiness.md#manual-writer-freeze-gate-for-a-later-approved-window).
3. Restore and verify the final encrypted snapshot. Re-run `copy-b2-images` for that exact final archive and review counts, B2 maps, external references and historical dispositions. Keep the old Cloudinary assets and the previous site available. A rehearsal archive and its media map cannot authorize the final import.
4. With separate approval bound to the final archive digest, run the guarded `restore-and-migrate <final-archive> --apply`. Confirm the dedicated Neon project `gentle-pond-04205540`, tier, database `priyopet_production` and fenced writer. Validate data counts, payment and stock totals, image positions, backup restores and authentication ownership. Record and resolve authorized dispositions through the guarded workflow.
5. Obtain separate live switch approval. Configure only the approved runtime and feature settings, onboard the named superadmin with MFA and recovery evidence, then enable the dedicated Neon writer and route the live application. Keep outbound messaging and real payment activation independently gated.
6. Before the switch, rollback restores the recorded Atlas assignments and keeps the Neon writer fenced. After accepting post-switch writes, stop both writers and reconcile the Neon changes before restoring traffic to Atlas. Preserve the migration checkpoint and both archives.

## Verification checkpoint

Private bucket, source archive and media read-back verified. The isolated SQL rehearsal registered and replaced 11 product image positions, then replayed without another change. It matched 13 products, 14 SKUs, 1,302 units, one historical order, 45 appointments and four password hashes. Payment, order line, campaign and inventory checks matched. The review remains open for four orphaned carts, an unresolved inventory hold and three external catalogue image references. The source evidence still records all 14 originally unconfirmed references.

All 419 automated tests passed with zero failures in the completed runs. These include 129 legacy backend, 184 PostgreSQL, 59 release, 41 frontend and six Preview proxy tests. The frontend and backend production builds, application and foundation TypeScript checks, scoped lint and whitespace checks passed. The frontend build reported its existing bundle-size and Browserslist warnings. The Windows sandbox initially blocked esbuild and Node test worker creation. The reruns with subprocess access passed. The protected release and the live production environment are separate acceptance targets.

### Hosted release evidence

Both protected release profiles use application commit `5402477ea2bca660fc0f6f7209babf998d38688b`. GitHub `main` remains at `33bfc62f17ad69dcfafaba272405e27c349d9ff6`.

| Profile | Frontend | Frontend deployment | Backend deployment |
| --- | --- | --- | --- |
| Protected staging | [Application](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) · [Setup Wizard](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/admin/workspace?view=settings&section=setup) | `dpl_AGacYBR21YDCx7pe1WXm9d8fL2L4` | `dpl_Drm4w8BBvfwgM2BQLGPyF9UBexWX` |
| Read-only candidate | [Application](https://priyopet-frontend-candidate-bepros-projects.vercel.app/) | `dpl_FXUdnyt6VLtQnQ1xyaVr312Km28D` | `dpl_FeRWrXgLqpzNFZvS7mRZXVG8RiFJ` |

The hosted candidate returned 302 for anonymous frontend and backend requests, HTTP 200 for authenticated readiness and HTTP 503 `RELEASE_READ_ONLY` for a write attempt. The independent Neon preflight confirmed `gentle-pond-04205540`, `br-dark-sunset-bnlshru0`, `priyopet_production`, schema readiness and a disabled runtime login. The live website remains on Atlas.

Protected Chromium verification passed across all six synthetic roles. Staff checks covered administrator MFA and the four-step Setup Wizard, clinical, reception and manager scope, and finance, pharmacy and recovery views. Customer checks passed for private cart and order history, eligible invoice PDF, account export, refresh rotation after reload and logout. The first browser script raced its own explicit refresh against the application's automatic restore and received `409 REFRESH_CONFLICT`. The focused rerun observed the real cookie rotation and serialized the explicit check with the application lock, then passed. The storefront passed at 390 and 1024 pixels. A separate temporary synthetic product proved default selection of a purchasable variant and exclusion of a disabled variant, and was archived after the check.

Live application routing to B2, approved clinical upload/download with the live key, final Atlas freeze, final import, writer activation and live cutover remain pending. The protected deployment did not receive the production bucket key.
