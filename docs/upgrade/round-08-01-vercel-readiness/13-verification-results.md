# Verification results

The historical Round 8 baseline was 378 tests. Round 8.1 recorded **392 passing tests and zero failures**.

| Suite | Passed | Failed | Evidence |
| --- | ---: | ---: | --- |
| Existing backend MongoDB | 129 | 0 | 20 test files using local generated records. |
| React | 40 | 0 | Six test files. |
| Existing PostgreSQL | 184 | 0 | 30 test files including generated MongoDB conversion, repeat-safety and contract parity. |
| Round 8 and Vercel | 39 | 0 | Three test files. Fourteen additional cases cover release profile and URL validation, secure cookie origin, replayed and concurrent scheduler claims, hosted provider gating, signed object size and digest, attachment ownership and repeat completion. |

The primary JSON reports in the ignored `server/postgres.local/` tree are `round081-mongo-results.json`, `round081-frontend-results.json`, `round081-postgres-results.json` and `round081-workflow-results.json`. The focused Vercel suite passed all 11 checks again after adding the hostname pin. The repeat has its own report and is excluded from the 392-test total. The frontend and backend production builds, frontend TypeScript, backend foundation TypeScript, both lint checks and tracked whitespace check passed. Local esbuild initially hit the Windows subprocess restriction and the release build passed with subprocess execution permitted. An intermediate compile found three TypeScript mismatches in the new query, OpenAPI and provider types. They were corrected before the passing build. Vite retains its existing bundle-size and Browserslist warnings.

| Check | Evidence |
| --- | --- |
| Native archive tools | PostgreSQL 18.7 Windows binaries from the official EDB distribution, downloaded into the ignored workspace tools directory and verified against the published SHA-256. Only the archive clients and support DLLs were extracted. |
| Native restore | **PASS**. `pg_dump` exported a repeatable read snapshot from 55434. Archive listing and checksum verification completed. `pg_restore` restored into 55436 in one transaction. Eight schemas, 123 tables, 25,818 rows, 11 private files and five invoices matched. Application/business-row fingerprints include historical credentials, financial and inventory rows and private bytes. |
| Native rollback comparison | **PASS** immediately after restore. No tables differed. After the new synthetic integration writes and migrations, the read-only reconciliation identified 76 divergent tables and returned the expected refusal to roll back blindly. |
| Vercel configuration | **PASS locally**. Programmatic Preview rewrites sent paths to the paired backend, used a server-only bypass reference and excluded API, assets and design preview from the SPA fallback. Production-only cron settings were evaluated. The compiled handler returned safe 503 responses for missing datastore and PostgreSQL configuration. |
| Chromium | **PASS locally**. Super Admin, Administrator, Doctor, Receptionist and Manager rendered at 1440, 768 and 390 pixels with zero horizontal overflow. The Customer login route reached the page-readiness timeout in the combined run and passed the unchanged checks in an isolated rerun. Scoped doctor and reception reports remained restricted. [Combined run](screenshots/round08-all.json) · [Customer rerun](screenshots/round08-customer.json) |
| External backup and operator tools | Default dry inspection completed without a remote connection. Actual encrypted offsite upload, hosted restoration and release provisioning await an authorized staging environment. |
| Staging fixture tooling | Local dry inspection printed fixture digest and counts. The authorized remote staging import path was prepared and remains unverified on Neon. |
| Review endpoints | HTTP 200 on the local frontend at 5176 and API readiness at 4406. |
| Scope | Local loopback databases and fixture accounts only. No live data, external provider sends, live Git branch changes or Vercel deployments. |

The deployed storefront HTML/script inspection used public assets only. Actual hosted Vercel packaging, deployment protection, proxy cookie behavior, real Neon pooled transactions, S3 transfer and provider callbacks remain unverified.
