# Round 9.3 production preparation

## Release state

The live website continues to write to MongoDB Atlas `priyopet`. The homepage, shop and legacy API health returned HTTP 200 before and after preparing the candidates. GitHub `main` still points to `33bfc62f17ad69dcfafaba272405e27c349d9ff6`. The GitHub CLI reports repository write access and zero Actions workflows. It returns HTTP 404 for the repository webhook list. Automatic approval review blocked committing the follow-up until trigger isolation is confirmed, so those changes remain in the working tree. The owner previously confirmed that both personal Vercel Git connections were disconnected.

Neon project `priyopet-production` (`gentle-pond-04205540`) is on the Free plan in `aws-us-east-2`. PostgreSQL 18 database `priyopet_production` is on its default branch `main` (`br-dark-sunset-bnlshru0`). It has 36 applied workspace migrations, 131 application tables and zero business accounts, orders or clients. The production runtime, read-only candidate, migration and backup identities have separate credentials in the restricted workstation folder. Staging remains in project `still-rice-70119577`, on that project's `production` branch. It received the additive customer locale migration and retains its synthetic fixtures.

| BePro deployment | URL | Evidence |
| --- | --- | --- |
| Staging frontend | [Protected Preview](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) | `dpl_HNWBEHYB85K3gbyQMxN98L8PFd22` |
| Staging backend | [Protected readiness](https://priyopet-backend-git-crm-bepros-projects.vercel.app/api/readiness) | `dpl_Fq3gp8jGkvp9W7hJU8gYcxsvmuVU` |
| Production candidate frontend | [Protected candidate](https://priyopet-frontend-candidate-bepros-projects.vercel.app/) | `dpl_FS1nxHZM28DGnMSPCH3mRLMaz9yY` |
| Production candidate backend | [Protected readiness](https://priyopet-backend-candidate-bepros-projects.vercel.app/api/readiness) | `dpl_JAtcj69qTWSpPDiwYNjL45CkYSDQ` |

Vercel built the deployments from reviewed commit `fdbab3387c85a7689a2f54ab283f8bc33860a537`. The candidate used `--prod --skip-domain`. Its deployment-specific Vercel aliases have Vercel Authentication. The sites require sign-in for anonymous browsers. The protected staging and production build probes each verified direct and proxied database readiness, storefront and login shell routes, and anonymous redirects. The candidate probe also verified that a registration request and an administrator login request each receive `503 RELEASE_READ_ONLY`. Probe deployments `dpl_6tcE2M43yTWd56goZifTzqXkq7X6` and `dpl_9afrQe34gaFWb8ptemq7ryHKzYuF` were unaliased. [Vercel staged production deployments](https://vercel.com/kb/guide/set-up-a-staging-environment-on-vercel)

## Current changes

- The Neon profile selects different staging and production database names. Protected Vercel Production Candidates use a separate restricted reader role and return 503 for application writes. Live mode needs an explicit value and the approved live origin. Production cron and provider activation remain separately gated.
- The server-side Vercel OIDC proxy supports both Preview and isolated Production Candidates. The candidate accepts only a pinned candidate backend origin. Vercel's Trusted Sources rules must keep Preview-to-Preview and Production-to-Production permissions separate.
- `server/scripts/atlas-backup.ts` verifies the Atlas URI and source collection inventory, streams ciphertext to the private archive directory, checks integrity and restores only to a fresh loopback MongoDB daemon and alternate namespace. `restore-and-convert` verifies the archive digest and database identity, keeps the restored daemon available during conversion, and disables the local TTL monitor so expired evidence cannot disappear during inspection. `server/scripts/atlas-migrate-rehearsal.ts` requires an independently identified loopback PostgreSQL target and records review references only in the restricted rehearsal directory.
- `server/postgres/neon-backup-grants.sql` gives the dedicated reader access to the migration catalogs and application tables. `server/scripts/neon-backup.ts capture-local` makes an encrypted archive in the protected release folder and verifies the source profile and role. `pg_dump` uses full hostname and certificate verification with the same public root set as Node. The existing `backup` command still requires a verified independent S3 copy. Apply backup grants after release migrations. [Windows PostgreSQL binaries](https://www.postgresql.org/download/windows/) and [age recipient support](https://age-encryption.org/pq-warning)
- Signed-in PostgreSQL customers can save Bengali or English to their account. The frontend scopes the preference cache and queued updates to the active session. Existing public and legacy browsing retains its local preference behavior.
- The locally verified checkout follow-up presents stock, quote, payment-reference and uncertain-result errors in the selected language. If authentication changes while checkout or recovery is in flight, the old screen stops processing results and leaves the original customer's idempotency key available for recovery. The hosted deployment evidence above applies to the earlier reviewed commit.

## Atlas restoration and migration rehearsal

The runner used the existing `server/.env` in place through the native MongoDB driver and database tools. The Atlas SRV URI resolved to the database `priyopet` and matched the expected collection inventory. The source remained read-only. The age-encrypted archive matched its SHA-256 manifest and restored on loopback into `priyopet_atlas_rehearsal`. All 73 documents across 12 collections and their index counts matched the source inventory. It is a logical backup taken while the shop was live, so it is rehearsal evidence. A final consistent archive must follow the approved write freeze.

| Source | Target or retained evidence |
| --- | --- |
| `admins`, `customers` | `priyopet_identity.accounts` and `password_credentials`. Realm, legacy public IDs and password hashes are preserved. |
| `refreshtokens`, `customerrefreshtokens` | Retain source archive evidence. Old sessions do not transition to the PostgreSQL runtime. Users sign in again. |
| `categories`, `products`, `shopsettings` | Commerce categories, products, ordered image references, base and variant SKUs, balances and shop settings. Existing quantities form the opening journal, with any reliable prior movement kept separately. |
| `carts` | Customer-owned commerce carts and lines. Four of the seven source carts referenced missing customers and were held for review. |
| `orders` | Sales order, line snapshots, payment claim and decision evidence, status history, checkout evidence and review holds. |
| `campaigns`, `appointments`, `slotblocks` | Campaigns, days, appointment snapshots, claims and decisions, history, occupied and blocked slot claims. |
| Optional `stockmovements`, `operationguards`, `productimageassets` | Journal evidence, interrupted-operation review and verified asset registrations. These collections were absent from this archive. Legacy image URLs still migrate without assigning cleanup rights on unproven ownership. |

The isolated PostgreSQL replay added no duplicate rows. Four password hashes, one shop order and its item snapshots, exact poisha aggregates, 45 campaign appointments, 42 occupied slots and 14 SKU opening balances were checked. Differences were zero for checked financial totals and statuses, order-line values, campaign identity/date/slot/payment fields, source per-SKU balances, opening journal balances and account hashes. The expected review exit persisted four orphan-cart references and one unresolved historical inventory case. Historical order and image evidence stays available for review. Imported image URLs can still display, but provider cleanup requires separate ownership evidence. The rehearsal created zero sessions and notification jobs.

## Verification and gate status

| Verification | Result |
| --- | --- |
| Local MongoDB backend suite | 129 passed |
| Local PostgreSQL suite | 175 passed initially. A local database connection check prevented the nine-case HTTP suite from starting. The isolated contract rerun passed all 12 cases, including those nine. 184 distinct PostgreSQL cases passed across the runs. |
| Release/workspace, frontend and proxy | 43, 41 and 4 passed respectively, including the new bilingual checkout error cases. |
| Compilation and builds | Backend and frontend release builds and TypeScript checks passed. Vercel built all four retained deployments. |
| Six roles | Superadmin, administrator, doctor, receptionist, manager and customer logged in and reached their permitted data through the local HTTPS application connected to Neon staging. Hosted route and protection probes passed. Signed-in hosted browser workflows still need a Vercel browser session. |
| Neon production recovery | The dedicated backup reader captured an encrypted archive of the empty production database. A fresh loopback PostgreSQL restore recovered 131 tables and 36 workspace migrations, with zero accounts, orders and clients. Independent retention and joint database/private-file recovery still require approved configuration. |

The tracker has 37 implemented and awaiting verification, 22 partially implemented, 12 awaiting verification, five awaiting owner decisions, five awaiting external configuration and five future-scope records. These are the existing implementation statuses across 86 records. All 12 baseline protections and 24 parent owner decisions remain tracked. [Requirements tracker](../PRIYOPET_IMPLEMENTATION_TRACKER.md)

## Remaining work and cutover sequence

1. Resolve or explicitly disposition the four orphan carts, the historical inventory hold and unconfirmed image ownership. The archive is the source of evidence. Avoid fabricating a customer link or a stock effect. Complete the remaining implementation work in the tracker, including full parity, localization, audit and privacy coverage, operational alerting and outstanding clinical and financial workflows. [Remaining requirement records](../round-08-01-vercel-readiness/12-release-blockers.md)
2. Confirm the repository webhook gate before publishing the reviewed development branch. Prove signed-in hosted workflows with a Vercel-authenticated browser. Complete named administrator enrollment, recovery approval, provider and private file storage controls, business acceptance and separate encrypted backup retention. Rehearse database and file recovery together and finalize the downtime budget and incident responsibilities.
3. Verify the guarded hosted import and the switch that fences all legacy writers before scheduling cutover. `restore-and-convert` currently targets only a local PostgreSQL rehearsal. Obtain explicit authorization for cutover once these and the other readiness gates pass. During the approved window, freeze legacy writes, take and verify a final archive, capture asset and transaction watermarks, and migrate into the dedicated Neon production target with the direct migrator. Keep public reads available if the legacy maintenance configuration permits. Compare final source and target records, exact payments, stock, bookings and holds. Stop on unexplained differences.
4. Build the explicitly live-mode release with the approved origins and writer role. Keep it behind deployment protection until the pre-switch checks pass. Assign the live domain within the approved window. Check TLS, routing, public paths, administrator MFA and core writes. Keep legacy write endpoints fenced while PostgreSQL serves traffic. Retain rollback artifacts and legacy hosting.
5. If rollback is required after PostgreSQL has accepted writes, freeze both writers, capture PostgreSQL and file changes since the cutover watermark, reconcile them under the approved procedure, and restore MongoDB write authority only after the reconciliation decision. [Original rollback checklist](../round-09-02b-bepro-preview/production-cutover.md)

The observed live CNAME TTL was approximately 30 minutes and the resolved address TTL approximately five minutes. Neither is an estimate of business write downtime. Freeze, archive, import and sign-off duration remain unmeasured under final production conditions. Keep the launch at **NO-GO** until the remaining gates have evidence.

## External release inputs

- Operations needs an approved separate encrypted backup store, regular restore and alert ownership, private file storage with reviewed IAM and lifecycle rules, and a named privileged operator with approved MFA recovery. See D02, D08, D10 and D22a.
- Messaging needs approved Meta, SMTP and local SMS configuration, verified sender identities, approved templates and consent/fallback rules. D09 governs activation. The candidates keep providers disabled.
- Clinical operation needs approved alerts and consent, dosing rules and drug substitution policies. Finance and inventory need approval for unit and lot handling, recognition, payment references, returns and refunds, cash closing and commissions. D03–D07 and D15–D22 cover these workflows.
- Owner approval of translated medical/financial text and role workspaces, hosted acceptance and operational trial are tracked in D11–D14. See the [owner decision register](../phase-03a-v2/09-owner-decisions.md).
