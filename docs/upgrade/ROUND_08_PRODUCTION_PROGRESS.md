# PriyoPet Round 8 production preparation

## Current hosted staging handoff

The current [Round 9.2B BePro checkpoint](round-09-02b-bepro-preview/README.md) records the new protected projects, reviewed commit, actual Preview configuration and hosted verification gates. The subsequent BePro approach replaces the project ownership dependency recorded in the [original Round 9.2 checkpoint](round-09-02-hosted-preview/README.md). The entries below record the earlier local release preparation.

The operational MongoDB application remains authoritative. The isolated review app uses 5176, 4406 and 55432. The separate test database uses 55433. No live data, provider dispatch, payments or deployment are authorized.

## Baseline and regression run

Round 7 retained 86 requirement and acceptance records, 12 preservation checks and 24 parent decisions. The current review starts with 22 partial records. Both original PDF sources and the existing matrix govern the work.

The dedicated test cluster started. Vitest initially hit a Windows subprocess restriction before loading its configurations. The local test runs use permitted subprocess execution, cached MongoDB binaries and the guarded test database. The historical 353 count remains a comparison point.

## Fresh isolated workflow cases

The existing frontend suite passed all 40 tests. The MongoDB run recorded 20 passing files in the Vitest cache before interruption. Its final assertion summary needs capture. The PostgreSQL run uses the test profile on 55433 and writes `server/postgres.local/round08-pg-results.json`. Keep the existing 353-test comparison separate from new cases.

Fresh guarded clusters `round08-integration` on 55434 and `round08-restore` on 55435 were initialized. The shared workspace migrator applied and replayed the full chain through 0032. Nine new cases passed against 55434, with synthetic policies in the test worker only. Evidence is in `server/postgres.local/round08-workspace-results.json`. The cases cover access, duplicate contacts, photos, booking conflict, rescheduling, clinical records, dose review, QR revocation, FEFO, nonzero balances, refund, cash close, commission, missing historical lots, credit and reminder consent.

The first typecheck caught a Vitest mock signature error. The corrected test also checks the exact reminder offsets. The recovery dry run confirmed an empty target. The installed embedded distribution lacks the archive executables, so the first restore attempt stopped before writing the target.

## Database and user interface

The full 30-file PostgreSQL baseline passed all 184 tests. The separate frontend run passed 40. The backend assertion report is being captured at `server/postgres.local/round08-backend-results.json`. The new `server/tests/round08/round08.workspace.test.ts` runs under `vitest.round08.config.ts` using the test profile on 55434. Its original nine groups passed. The extended rerun exposed a repeat fixture name collision on a unique preventive regimen, which caused four failures in dependent cases. Each synthetic regimen now has a run-specific name.

Migration 0033 was applied locally to both the review and integration databases. It preserves an intake warning separately from the clinician-authorized alert. The dedicated browser mode uses 5177 and 4407 with 12,000 synthetic clients and an open campaign on the test database alone. The normal review application remains on 5176 and 4406. The ordinary public campaign switch remains closed.

## Recovery rehearsal

The synthetic fixture fallback captured a consistent snapshot and restored 350 rows across 122 tables and six schemas into 55435. Fingerprint comparison included two private files and one invoice. A rollback dry run found no changed tables before new writes. Subsequent synthetic writes caused the comparison to refuse a blind rollback. Keep the restored reference for comparison. The native archive tools are still missing.

## Final local evidence and release preparation

The existing suites finished with 129 MongoDB backend tests, 40 frontend tests and 184 PostgreSQL tests passing. Round 8 added 13 integration, 11 release-configuration and one OpenAPI check. The recorded runs cover 378 unique tests with zero failures. This includes private document dispatch via mock email, nonzero ledger and inventory reconciliation, inter-user booking conflicts and scoped HTTPS cookies. The OpenAPI follow-up covers the eight previously undocumented success responses and verifies campaign export filters.

Chromium signed into six role sessions at 390, 768 and 1440 pixels. The administrator and manager charts caused mobile overflow. The revised grid and chart constraints passed the targeted follow-up. The isolated campaign accepted a pending booking. Scripted intake with a photo and guardian-reported concern persisted after reload in 1.494 seconds. Eighteen Bengali, English and phone search samples against 12,000 clients completed in 22–229 ms.

The gated release profile and same-origin frontend build are prepared. Migration and runtime identities use separate credentials and verify TLS and the target marker. HTTPS proxying, role-specific cookies and administrator MFA enforcement have isolated evidence. Provider delivery, hosted native backup, policy-driven approvals and actual cutover remain gated. Both builds and the frontend and backend lint checks passed. The local review app remains at 5176 and 4406.

The final [release report](round-08-production-readiness/README.md) links all verification evidence and the individual requirement matrix. It retains all 86 requirements and acceptance records, 12 baseline protections and 24 decisions. Partial implementations and pending approvals stay visible.

**Next task**. Progress is limited to locally authorized work. For an authorized synthetic staging rehearsal, commission separate TLS-backed staging accounts, enable the release identity marker, verify the actual grants and run native backup and restore with the selected archive binaries. Keep PostgreSQL staging and the operational MongoDB deployment separate. Before any cutover, close the remaining [release blockers](round-08-production-readiness/release-blockers.md).

## Round 8.1 Vercel continuation

- The production frontend's public JavaScript confirms `https://priyo-pet-zv4p.vercel.app/api`. Dashboard project links and deployment branch configuration remain unconfirmed. The working branch is `feature/priyopet-crm-upgrade`.
- The two project roots stay independent. Preview is PostgreSQL-only and must explicitly use a staging identity. The candidate release uses a same-origin frontend rewrite, a separately verified Neon role and TLS, and finite serverless maintenance. Staging credentials, payment controls and provider opt-ins are fenced from production.
- Official checksum-verified PostgreSQL 18.7 client tools successfully created and restored a native archive to the separate 55436 cluster. Eight schemas, 123 tables, 25,818 rows, 11 private files and five invoices matched the exported snapshot. The initial native rollback comparison found no divergent tables.
- Private S3 upload intents bind the staff account and authorized record, declared media type, length and digest. The existing PostgreSQL document payload and download model remains the permanent record. Provider delivery remains disabled in local and Preview environments.

The fresh automated totals are 129 MongoDB, 184 PostgreSQL, 40 frontend and 39 Round 8/Vercel tests. All 392 passed. The backend build, frontend release build, TypeScript and lint passed. Chromium passed six role smoke checks across two runs. The native difference check identified 76 divergent tables after subsequent generated writes and held failback.

**Round 8.1 resume point**. Continue from remaining product parity, financial correction, privacy and localization work in the [release blocker register](round-08-01-vercel-readiness/12-release-blockers.md). For hosted readiness, commission the approved Vercel and Neon Preview pairing using only synthetic data, verify both protected projects end to end, and rehearse the independent encrypted restore. The [Round 8.1 report](round-08-01-vercel-readiness/01-vercel-readiness-report.md) records configuration and decision gates. Keep the local review endpoints active and Atlas authoritative.
