# Round 9.4.1 engineering and release readiness

Round 9.4.1 adds resumable onboarding, integrated service and pricing controls, operating policies, editorial images and bilingual homepage copy, private storage usage and snapshot branding for newly issued documents. It also preserves the confirmed Cloudinary originals in the commissioned Backblaze bucket. Atlas remains the live system of record and the production Neon writer remains fenced.

## Settings and consumers

Use `/admin/workspace?view=settings` on the protected staging application. The `section` values below select each settings group. Settings API calls require the existing active staff identity. Superadmin-only controls enforce their permissions in the API as well as the UI.

| Section or related route | Controls and consumers |
| --- | --- |
| `setup` | Seven saved steps, reviewed or skipped status, step navigation and completion. The wizard embeds clinic, website, services, permissions, payment and delivery, operating policy, medical files and storage controls. Existing staff, schedules and backup workflows remain separately accessible. |
| `clinic-profile`, `website` | Bilingual hours, public clinic contact and logo, homepage copy and banner, and public images for active categories, campaigns and doctors. Brand details and the selected logo are snapshotted for future prescriptions and invoices. |
| `services` | Create, search, page, change price and name, and activate or retire clinic services. Management can also use the embedded POS service editor. Existing draft and issued line amounts retain their snapshots. |
| `payments` | Superadmin manual shop and campaign bKash instructions, optional verified merchant QR, and the existing editable delivery charge. Protected releases keep real payment instructions disabled. |
| `operating-policy` | Invoice prefix and preferred A4/80 mm format, an optional invoice discount ceiling and refund request/authorization ceiling, expiry alert lead time from 60 days, shop account signup availability, and approved notification-channel controls. Consumers include invoice issuance, discount/refund checks, shop registration, inventory reports, dashboard counts and dispatch-time notification gating. Existing clinical and financial posting approvals remain required. |
| `business`, `permissions` | Locale and refresh settings, sales velocity and duplicate phone policies, and baseline role-area restrictions. |
| `medical-documents`, `privacy` | Separate upload policies and existing case-based authorization. Client-link, merge and privacy review workflows remain available. |
| `storage`, `operations` | Bucket retained bytes and warnings at 70%, 85% and 95%, scheduled work and backup health. Incomplete storage listings show a lower bound. |
| `/admin/workspace?view=staff`, `?view=calendar`, `?view=comms&section=templates`, `?view=reports&section=commissions` | Existing staff setup, doctor registration and schedules, notification template approval and dated commission rates. |
| `/admin/products`, `/admin/shop-settings`, `/admin/slots` | Existing catalogue, product image replacement, delivery and campaign slot settings. |

## Media evidence and remaining verification

The verified Atlas snapshot contained 14 image references. Eleven verified same-account Cloudinary originals and their two WebP renditions passed Backblaze read-back. The 33 objects use 8,525,057 bytes. The public route resolves only the registered public derivative. Originals use a separate private prefix. The synthetic verification checked anonymous denial, successful signed download, denial after 45 seconds and cleanup of the exact test version. Existing Cloudinary source assets and historical order data remain intact. A fresh local conversion registered 11 assets, replaced 11 approved catalogue positions, preserved 11 verified historical URL aliases and replayed without a second change. It matched all prior record, password hash, finance and stock checks. The known orphan carts, historical stock hold and external images remain in the exception review. The earlier interrupted attempt stopped on a connection reset. An existing legacy URL registration takes precedence if there is a conflict.

The three URLs use Daraz, Miki Pet Store and a Google-hosted thumbnail. Ownership has not been established. The existing product editor can replace each with an authorized uploaded image after the target catalogue is available. The MongoDB application retains its Cloudinary uploader and cleanup. The upgraded application routes new media through the configured PostgreSQL/B2 provider. Read-only Cloudinary discovery remains in the migration command. Historical and unresolved URLs can still be served by their original hosts.

### Temporary hosted verification credentials

The supplied bucket key is scoped to the private bucket and cannot create application keys. Create a **temporary** key in Backblaze with the existing `priyopet-medical-production` bucket, exact file prefix `verification/round941/`, and an expiry within 72 hours. Grant `listFiles`, `readFiles`, `writeFiles` and `deleteFiles` and omit account-wide capabilities. In the Backblaze console, select bucket-restricted Read and Write access. If expiry is unavailable there, use `b2_create_key` under the owner's authorized account administration. Add only this key to the protected backend Preview environment as `PRIYOPET_B2_PREVIEW_ACCESS_KEY`, `PRIYOPET_B2_PREVIEW_SECRET_KEY` and `PRIYOPET_B2_PREVIEW_APPROVED=1`. The server validates the actual account scope, prefix, capabilities and expiry before enabling it. The production key belongs only in the future approved production backend. [Backblaze application keys](https://www.backblaze.com/docs/cloud-storage-application-keys)

For direct browser PUT and GET, allow the protected staging **frontend** origin only in the bucket's CORS policy for the test operations, with `Content-Type` and `x-amz-meta-sha256` on PUT. Verify clinical upload and completion, scoped signed download, expiry and cross-account denial through synthetic records. Clean up only the created verification versions and revoke the temporary key at the end. B2 prefix isolation remains enforced separately from CORS. [Backblaze S3 app key requirements](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys)

## Backup and operational readiness

The Windows task `PriyoPet-Neon-Backup-production` uses the existing restricted reader and encrypts locally at 03:00 or on the configured user's sign-in. Its private settings require the production writer to remain disabled. A registered execution produced a 494,307-byte archive with a matching SHA-256 manifest. Age authenticated its full decrypted stream, and PostgreSQL parsed the complete archive into a local null sink. A repeat task execution exited `0` and recorded `already-captured`. Independent cloud storage and a monthly recovery restore with approved business data remain open. Keep the private age recovery identity and operator responsibility separate from the live host. The task runs while the configured Windows user is signed in.

## Verification and deployed revision

- **424 automated tests passed** across 129 legacy backend, 184 PostgreSQL, 64 release, 41 frontend and six Preview proxy checks. Five tests were added. Both production builds, TypeScript, scoped lint and whitespace checks passed. The frontend build retained bundle-size and Browserslist warnings.
- **Settings propagation.** Local tests confirmed persisted setup progress and revisions, billing-service price changes with historical draft prices intact, role denial, invoice numbering/format and discount limits, online registration pause, public content, and owner-scoped editorial asset assignment. Storage thresholds and restricted-key validation were tested with synthetic responses. Live B2 credential activation and medical file acceptance require the separate key and hosted checks.
- **Git and Neon.** Application commit `93cd47459410451876956e4691325acd16bf278d` was pushed to `feature/priyopet-crm-upgrade`. GitHub `main` remained at `33bfc62f17ad69dcfafaba272405e27c349d9ff6`. The independent Neon preflight confirmed the `gentle-pond-04205540` production project, schema readiness and disabled runtime login.

| Profile | Frontend | Frontend deployment | Backend deployment |
| --- | --- | --- | --- |
| Protected staging | [Application](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) · [Settings](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/admin/workspace?view=settings) · [Setup Wizard](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/admin/workspace?view=settings&section=setup) | `dpl_9qCJT4AU2yLbiTi9x8KrD5BDQ3Dx` | `dpl_4nc1JM6MYSXGjDBVBb36pvwJ8ZFD` |
| Read-only candidate | [Application](https://priyopet-frontend-candidate-bepros-projects.vercel.app/) | `dpl_Gbu654c7amHAnLUzWmAjc1Th28Zi` | `dpl_5y8VH7GCEiK13vYHw32tduCStoEX` |

The candidate required Vercel authentication, returned HTTP 200 readiness and rejected a write with HTTP 503 `RELEASE_READ_ONLY`. Hosted Chromium passed 20 checks across six synthetic roles, including both administrator MFA flows, the expanded wizard, settings groups, role isolation, and customer session restoration and logout. A temporary homepage title saved through the normal settings endpoint appeared in the browser and was reverted. The storefront passed at 390 and 1024 pixels. A separate synthetic variant check verified default selection of the available variant and exclusion of a disabled variant. Staging PostgreSQL image verification covered upload validation, persistence, replacement, denial of deletion while referenced and controlled cleanup. Hosted staging kept live payment details and live storage credentials disabled. Verification of an approved live merchant, hosted clinical B2 and owner financial acceptance remains open.

## Remaining software and approval gates

The [engineering and operational assessment](round-09-04-01-requirement-assessment.md) tracks the software and operational states separately. Known software gaps include complete bilingual translation and all dashboard/report surfaces, per-variant image assignments and management of private doctor signatures, reusable service categories and doctor-specific fees, configurable tax and cross-channel financial corrections, comprehensive privacy disposition, and end-to-end backup and monitoring evidence. Owner decisions govern billing recognition and taxes, credit/refund and stock disposition, appointment and clinical policy, commission corrections, audit and clinical retention, and document or provider approvals. Preview B2 still requires the scoped key and hosted fixture verification. Outbound messaging requires its approved Meta, SMTP and SMS credentials and recipient/consent policy.

## Release checklist

1. Complete the remaining required engineering and owner UAT. Approve the new settings and media in protected staging and verify candidate writer denial.
2. Independently approve the Atlas maintenance window and manual writer freeze. Verify the frozen snapshot, encrypted restore, media originals/renditions, archive-bound map and reconciliation exceptions.
3. Obtain digest-bound approval for the final Neon import and verify the dedicated target, totals and disabled writer. Record historical exceptions without modifying the source.
4. Obtain separate approval for onboarding, application writer enablement and domain switch. Keep external messaging and payment activation separately gated. Preserve rollback evidence and reconcile post-cutover writes before returning authority to Atlas.

See the [manual freeze and rollback procedure](round-09-03-03-readiness.md#manual-writer-freeze-gate-for-a-later-approved-window).
