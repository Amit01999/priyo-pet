# Neon staging and verification

## Database identity and demo data

The existing Neon project is `priyopet-staging` (`still-rice-70119577`) in `org-empty-wind-25108343`. Its default branch `production` (`br-gentle-recipe-bo5gm0mx`) belongs to this isolated staging project. The PostgreSQL 18 database `priyopet_release` in `us-east-2` reports release marker `staging`. Prior migration verification recorded 130 tables, 304 indexes, 643 constraints and 35 workspace schema versions. Round 9.2 used the pinned pooled Neon target and checked the `priyopet_release_runtime` role, `staging` marker and synthetic account domain before adding data. The existing database schema and six accounts were reused.

| Record | Total after demo preparation |
| --- | ---: |
| Synthetic sign-in accounts | 6 |
| CRM clients and pets | 3 each |
| Doctor availability and clinic appointments | 3 each |
| Consultations | 2 |
| Draft prescriptions and historical vaccination records | 1 each |
| Published shop products | 1 |
| Pharmacy catalogue items and suppliers | 2 items, 1 supplier |
| Pharmacy batches | 0 |
| Clinic invoice drafts | 1 |
| Historical shop orders | 3 |
| Shop inventory movement records | 5 |
| Message jobs | 0 |

The synthetic CRM records use the ordinary staff endpoints, including a finalized consultation with a historical vaccination entry and a prescription draft. A clinic service is linked to the draft invoice. The migration rehearsal importer inspected and accepted a digest-pinned fixture with three already-existing order scenarios. The snapshots represent pending verification, a verified delivered sale and a rejected cancelled sale. The first import returned three imported. The replay returned three existing. Four legacy stock receipts were imported as evidence already included in opening balances. No payment moved and no order was sent to a provider. The historical delivery values belong to these synthetic snapshots.

The ignored local runner `server/postgres.local/neon-staging/round09-demo.mjs` uses the tracked APIs and invokes `server/scripts/rehearse-workspace.ts` against the approved synthetic profile. Its historical input is `server/postgres.local/synthetic/round09-hosted-demo.json`, also ignored. The importer verifies the fixture digest, role, release marker, source domain and migration marker. The PostgreSQL runtime and staging account credentials stay in the existing protected local directory. No credentials, test passwords or private records belong in a deployment upload.

Pharmacy purchase and lot release require approved inventory policy. The existing digest importer has no workspace lot format. Those gates remain closed, so there are no synthetic purchases, batches or pharmacy stock. Issued clinical documents, posted clinic finances, cash transactions and live messages remain subject to their own policy and credential gates. The historic shop records and invoice draft provide safe read scenarios for financial views.

## Evidence by environment

| Check | Result |
| --- | --- |
| Frontend release build | `npm run build -- --mode postgres-release` passed. The first sandboxed attempt could not spawn esbuild. The build passed with native subprocess access and reported existing Browserslist and bundle size warnings. |
| Backend production build | `npm run build --prefix server` passed. |
| Proxy tests and configuration typecheck | Three isolated Node tests passed. Verified server-issued OIDC header replacement, target isolation, cookie filtering, preserved API errors and PDF bodies, and suppressed platform redirects. TypeScript check of `vercel.ts` passed. |
| Existing backend release safeguards | All 12 cases in `server/tests/round08/vercel.test.ts` passed. |
| Local Vercel CLI emulator | Windows denied creation of a CLI builder-cache symlink. The emulator could not bind its loopback port. Vercel function packaging and platform rewrites still require an actual protected Preview check. |
| Local HTTPS application connected to Neon | Eleven smoke checks passed again. Both administrator MFA accounts, all five staff dashboards, customer account and cart access, staff/customer separation, origin validation, refresh rotation, logout and persisted CRM, appointment and consultation workflows passed. |
| Local Chromium against Neon | Customer login, cart rendering and session restoration on reload passed. |
| Synthetic orders and documents | Customer order history returned all three new records. The delivered verified order served a PDF. The pending order and anonymous download were denied. |
| Hosted browser and API verification | Blocked at Vercel project access. No hosted URLs, protected cross-project token exchange, six-role hosted verification, responsive bilingual check or Vercel-to-Neon latency measurement are available. |

File changes for Round 9.2 include `vercel.ts`, `api/priyopet-preview.mjs`, `scripts/priyopet-preview-proxy.test.mjs`, `package.json`, `package-lock.json`, the reports in this directory and updates to `PRIYOPET_IMPLEMENTATION_TRACKER.md`, `ACCELERATED_IMPLEMENTATION_PROGRESS.md`, `ROUND_08_PRODUCTION_PROGRESS.md` and the Round 8.1 Preview deployment handoff.
