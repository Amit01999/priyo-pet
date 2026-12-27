# Phase 3B.1 PostgreSQL foundation

## Application compatibility and scope

The existing Express entrypoint still initializes MongoDB through Mongoose and never opens a PostgreSQL connection. Existing React pages, auth, MongoDB models, business data and routes retain their drivers and contracts. PostgreSQL runs through explicitly selected local commands and tests. This phase establishes infrastructure, synthetic SQL proofs and print/localization prototypes. The new CRM schema, MFA, live migration, PostgreSQL API parity, deployment and the separately approved UI/UX milestone remain later work.

The implementation follows Phase 3A.2 and owner V2 requirements PP-02, PP-03, PP-12, PP-15, PP-16, PP-43, PP-45, PP-46, PP-66 and PP-67, acceptance criteria AC-02/AC-13 and BASE-01–12. Prototype evidence does not complete those business features. [Final design readiness](phase-03a-02-final-readiness.md) · [Implementation tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md)

## Installed versions and files

| Component | Version or implementation |
| --- | --- |
| Node.js and npm | Node 22.14.0, npm 10.9.0 |
| Drizzle ORM and driver | `drizzle-orm@0.45.4`, `pg@8.23.1` |
| Drizzle tooling and types | `drizzle-kit@0.31.11`, `@types/pg@8.23.1` |
| Windows PostgreSQL | Native PostgreSQL 18.7 from portable `@embedded-postgres/windows-x64@18.7.0-beta.19`, installed in the temporary directory without Windows service registration |
| Docker alternative | PostgreSQL 18 image with separate dev and test clusters |
| PDF renderer | Installed Chrome 160.0.8195.45 using Chromium print, with existing PriyoPet logo and Noto Sans Bengali assets |

- Tooling and examples use `server/package.json`, its npm lockfile, `server/.env.example`, `server/drizzle.config.ts`, the generated `server/drizzle/` SQL/history, `server/tsconfig.foundation.json`, `server/eslint.foundation.config.mjs` and `server/vitest.postgres.config.ts`.
- Infrastructure uses `server/src/db/postgres/{config,client,errors,transaction}.ts`, the namespace export in `schema/index.ts`, `server/postgres/{compose.yaml,initialize.sql,bootstrap.sql,bootstrap.ts,local.ps1}` and `server/scripts/postgres.ts`.
- Isolated contracts, proofs and rendering use `server/tests/postgres/`, `server/src/localization/display.ts` and `server/scripts/{pdf-samples.ts,pdf-previews.ps1,legacy-smoke.ts}`. The isolated CI workflow is `.github/workflows/postgres-foundation.yml`.
- Documentation is this report, the implementation tracker and the [Phase 3B.1 artifacts](phase-03b-01-artifacts/transaction-test-summary.md). Existing regression assertions and runtime routes were preserved.

## Local setup and commands

Work from `server/` and run `npm ci` there if packages are not installed. Root frontend commands use the repository's existing root npm dependencies. No changes to existing `.env` files are needed. Use PowerShell variables from `server/.env.example`. The passwords shown below are publicly documented local-fixture examples and must not be used on other systems.

```powershell
$env:POSTGRES_DATABASE_URL = 'postgresql://priyopet_dev_app:priyopet-dev-only@127.0.0.1:55432/priyopet_dev'
$env:POSTGRES_TEST_DATABASE_URL = 'postgresql://priyopet_test_app:priyopet-test-only@127.0.0.1:55433/priyopet_test'
$env:POSTGRES_BENCHMARK = '1'
```

Docker Compose provides a persistent dev volume, a temporary-filesystem test cluster, restricted roles, loopback-only host ports, health checks and automatic extension bootstrap. It was unavailable here. Change the compose port variables and connection URLs together. The stop command retains the development volume.

```powershell
docker compose -f postgres/compose.yaml --profile dev --profile test up -d --wait dev test
docker compose -f postgres/compose.yaml --profile dev --profile test stop dev test
```

The Windows alternative uses local PostgreSQL binaries and stores each target under its own ignored `server/postgres.local/` directory. Download the package to a disposable directory or use an approved existing portable bin directory. The bootstrap uses node-postgres because the portable server package omits command-line SQL clients. Windows restrictions may require normal authorization for loading native binaries and starting local services. No global packages, services or unrelated resources are needed.

```powershell
$portable = Join-Path $env:TEMP 'priyopet-b1-portable-pg18'
npm.cmd --prefix $portable install --no-save --ignore-scripts '@embedded-postgres/windows-x64@18.7.0-beta.19'
$bin = Join-Path $portable 'node_modules/@embedded-postgres/windows-x64/native/bin'
.\postgres\local.ps1 -Action start -Target dev -BinDirectory $bin
.\postgres\local.ps1 -Action start -Target test -BinDirectory $bin
.\postgres\local.ps1 -Action status -Target test -BinDirectory $bin
.\postgres\local.ps1 -Action stop -Target test -BinDirectory $bin
.\postgres\local.ps1 -Action stop -Target dev -BinDirectory $bin
```

Run the commands below while the appropriate target is started. The generator is file-only. Review SQL before applying it. The guard requires a selected `dev` or `test` database for all database commands. Benchmark report writes are enabled with the variable above. Specify `CHROME_PATH` if Chromium is installed outside the supported paths. Preview rendering is available on Windows.

```powershell
npm.cmd run pg:ready -- dev
npm.cmd run pg:ready -- test
npm.cmd run pg:generate -- --name=foundation
npm.cmd run pg:migrate -- dev
npm.cmd run test:foundation
npm.cmd run test:postgres
npm.cmd run pg:benchmark
npm.cmd run pdf:samples
.\scripts\pdf-previews.ps1
npm.cmd run typecheck:foundation
npm.cmd run lint:foundation
npm.cmd run build
$env:MONGOMS_VERSION = '7.0.24'
$env:MONGOMS_RUNTIME_DOWNLOAD = 'false' # Requires the MongoDB binary in the local test cache.
$env:MAIL_HOST = ''
$env:MAIL_USER = ''
$env:MAIL_PASS = ''
npm.cmd test
npm.cmd run test:frontend
npm.cmd run smoke:legacy
npm.cmd run verify:foundation
```

`verify:foundation` combines compilation, both isolated PostgreSQL test groups, benchmark, legacy MongoDB and frontend suites and production builds. It stops at the first failure. The GitHub Actions workflow provisions only a disposable PostgreSQL test service, runs separate proof checks and stops that service. It needs no production credentials and has no deploy job.

## Isolation, transactions and migration conventions

The PostgreSQL configuration accepts literal `127.0.0.1`, an explicit port, fixed target-specific database and role names, and no connection options, remote hostname, or target fallback. It validates the selected role, database and bootstrap marker before returning a pool. Roles lack superuser, database/role creation, replication and RLS-bypass privileges. The bootstrap-only owner grants CREATE inside its dedicated database for migration and fixture creation. Future deployed application roles should be narrower. The test role cannot change the marker. Proof tests create and remove only their own randomly named schemas inside the verified test database. The only application-chain migration creates the empty `priyopet` namespace. Drizzle stores applied migration identity in its separate journal. The migration CLI acquires a session advisory lock and releases the session on exit.

Pool size, connect timeout, idle timeout, statement timeout and lock timeout are bounded settings. A client query timeout and idle-transaction timeout bound stalled sessions. Pool shutdown is explicit and safe to repeat. The transaction helper checks out one connection and binds both driver and Drizzle work to it, rolls back on failure and discards broken connections. It can retry up to three times for recognized serialization/deadlock errors when the caller opts in. An interrupted or ambiguous outcome is not replayed. Keep notification, payment and other external side effects outside the retried callback. Pool/command logs expose coarse error categories rather than credentials, connection URLs, SQL details or record contents. [Drizzle migration reference](https://orm.drizzle.team/docs/migrations)

| Future schema convention | Application |
| --- | --- |
| IDs and compatibility | Native UUID or numeric surrogate selected per domain and mandatory scoped unique legacy ObjectId mapping where applicable. Preserve existing external IDs and snapshots, and migrate references by reviewed mapping. |
| Constraints | Foreign keys with intentional deletion policy; scoped uniqueness, explicit check constraints, partial unique indexes for active records, and exclusion constraints where overlapping doctor intervals matter. |
| Record metadata | `id`, `created_at`, `updated_at`, `created_by` and nullable `deleted_at` for mutable records where applicable. `timestamptz` for instants and `date` for civil/business dates. Retain provenance for imported records without inventing a creator. |
| History | Optimistic revisions on concurrent updates. Preserve immutable audit, money, job/effect, conversion and historical rows instead of overwriting them. Record explicit field exceptions for immutable/system/imported records as already defined in the design. |
| Money and units | Exact PostgreSQL `numeric` or checked smallest-unit integers, no JS floating-point ledger calculations. Convert from declared box/strip/base factors with exact integer conservation, and preserve factors and historical amounts. Compute Asia/Dhaka local dates explicitly. |
| Delivery | Versioned reviewed SQL, deterministic journal, fixture tables outside the production migration chain. No schema push or synchronization. Proposed real business change requires separate scope, approval and migration testing. |

## Proof and artifact evidence

- [Transaction proof summary](phase-03b-01-artifacts/transaction-test-summary.md) records the restored inventory, checkout counts, booking overlap and role/migration checks.
- [PostgreSQL search benchmark](phase-03b-01-artifacts/search-benchmark.md) contains plans and application/query latencies for 12,000 synthetic clients and 18,000 pets. It verifies expected IDs before timing. The final worst observed driver time was 33.891 ms, the highest category p95 was 17.030 ms and the database maximum was 15.498 ms. The planner used trigram GIN for a mixed-name substring and B-tree indexes for several exact lookups. It chose a sequential scan for a rare Bengali substring, with an earlier local driver outlier of 177.625 ms. Recheck index choices at production-like distributions. No UI, hosted environment, owner acceptance, clinical data or global phone uniqueness was tested.
- [Prescription PDF](phase-03b-01-artifacts/priyopet-prescription-sample.pdf) · [Rendered prescription](phase-03b-01-artifacts/priyopet-prescription-sample-p01.png)
- [Invoice PDF](phase-03b-01-artifacts/priyopet-invoice-sample.pdf) · [Page 1](phase-03b-01-artifacts/priyopet-invoice-sample-p01.png) · [Page 2](phase-03b-01-artifacts/priyopet-invoice-sample-p02.png)
- [Thermal receipt PDF](phase-03b-01-artifacts/priyopet-thermal-receipt-sample.pdf) · [Rendered receipt](phase-03b-01-artifacts/priyopet-thermal-receipt-sample-p01.png)

The PDF previews show Bengali conjuncts, vowel signs, punctuation, mixed names, currency digits, long wrapping, table alignment, page separation and complete boundaries. Inspection found no missing glyphs or overlaps in these fixtures. The two Noto fonts are embedded in each PDF. The A4 media boxes measure approximately 209.89 × 297.01 mm, and the nominal 80 mm receipt measures 80.09 × 170.01 mm due to Chromium's page rounding. The invoice fixture reconciles to ৳1,300.00 subtotal, ৳100.00 discount, ৳1,200.00 total, ৳700.00 paid and ৳500.00 outstanding. The QR box is inert and the prescription contains only fictional placeholder entries. A physical thermal printer and owner design approval are unverified. Continue evaluating Chromium rendering for future bilingual documents and preserve current production PDFKit paths. [Chromium-oriented PDF options](https://github.com/puppeteer/puppeteer/blob/main/docs/api/puppeteer.pdfoptions.md)

The localization prototype exposes Bengali and English display locales, one validation message key contract, date-only and Dhaka timestamp formatting, and exact BigInt minor-unit BDT formatting. It introduces no translation library, preference writes or production UI. The compatibility suite walks mounted router declarations and checks 69 distinct HTTP pairs, plus representative auth, IDs, admin/customer pagination, errors, monetary and date wire fixtures. Later parity work should run the same fixture journeys against the MongoDB and SQL adapters, record observed contracts, and project those into OpenAPI at Phase 3B.6.

## Results

| Check | Result |
| --- | --- |
| Dedicated PostgreSQL dev and test startup/readiness | **PASS**. Both native 18.7 targets verified with pg_trgm and btree_gist. Docker was unavailable. |
| Migration generation, development apply and replay | **PASS**. One initial migration, repeat generation detected no changes, and two dev applies left one journal row. |
| PostgreSQL migration, transaction, appointment proof suite | **PASS**. 17 tests, including marker protection, migration replay, exact results and interruption recovery. |
| PostgreSQL search benchmark | **PASS**. Two tests, 13 validated categories, 12,000 clients and 18,000 pets. Every measured driver sample was below one second. The separate server and driver distributions and actual plan choices are recorded in the benchmark. |
| Database-independent foundation and localization | **PASS**. 18 tests for guarded configuration, retries, locale formatting, 69 routes and contract fixtures. |
| Existing backend regression suite | **PASS** on the final full run. 120 tests in 20 files on isolated MongoDB 7.0.24. |
| Existing frontend regression suite | **PASS**. 16 tests in four files. |
| Production builds, TypeScript and scoped foundation lint | **PASS**. Backend and frontend builds, backend/foundation/frontend type checks and foundation lint. Frontend build emitted existing Browserslist and chunk-size warnings. |
| Existing application without PostgreSQL | **PASS**. Built startup on isolated MongoDB returned health and public catalogue responses, protected admin access returned 401, and Chromium rendered the storefront and admin login. |
| Bilingual PDFs and previews | **PASS**. Three synthetic documents and four rendered previews inspected. |
| Git whitespace and artifact checks | **PASS**. |
| Docker setup and hosted CI execution | **UNVERIFIED**. Both YAML files parsed locally. Docker was unavailable and hosted CI was not run. |
| Hosted performance, owner approval and physical receipt printing | **UNVERIFIED**. These require the relevant environment and owner gates. |

The final checks account for 136 existing and 37 new automated tests, including 19 that used real PostgreSQL. An earlier backend run saw the unchanged duplicate-payment-rejection concurrency assertion report two successful calls. The existing handler permits a second call to resume a pending stock restoration. The final full run passed and no assertion or business logic was changed. This timing-sensitive test remains a known baseline observation. For the PostgreSQL connection-interruption proof, the initial run exposed a socket error on a checked-out client. The helper was corrected and the final run passed without the unhandled error.

## Next-phase gates

Phase 3B.2 can begin in isolation with the reviewed identity/session schema and compatible preference adapter, and MFA design/enrollment/recovery proofs under D22a. Dashboard reference, formal design review, approved hosted fixtures and eventual production promotion are separate gates. MongoDB continues serving existing production traffic. No production or hosted systems were accessed.
