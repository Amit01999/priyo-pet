# Test and verification report

Runs used loopback PostgreSQL and a disposable standalone MongoDB 7.0.24 instance, generated accounts, SMTP stubs and a fixture asset provider. The test-only router was mounted independently of the operational Express entrypoint. No hosted database, actual provider or customer data participated.

## Automated results

| Suite | Passed | Failed | Evidence |
| --- | ---: | ---: | --- |
| Existing operational MongoDB | 129 | 0 | `npm test`, 20 files |
| Existing frontend | 40 | 0 | `npm run test:frontend`, 6 files |
| PostgreSQL foundation | 37 | 0 | Foundation units and compatibility 18, transaction/migration/appointment fixtures 17, search benchmark 2 |
| PostgreSQL identity | 31 | 0 | `npm run test:identity`, 4 files |
| PostgreSQL commerce | 36 | 0 | `npm run test:commerce`, 6 files |
| PostgreSQL sales | 35 | 0 | `npm run test:sales`, 5 files |
| PostgreSQL campaigns and assets | 33 | 0 | `npm run test:campaign`, 6 files |
| New Phase 3B.6A contracts | 12 | 0 | `npm run test:contracts`, 3 files |
| **Total distinct cases** | **353** | **0** | 341 baseline and 12 new |

The new cases comprise two live Express registration/guard checks, nine HTTP workflow tests and one large formatter test. The HTTP cases cover realm headers, login/registration/refresh/logout and profile, catalogue and directory, checkout/cart/quotes and payments, imported hold, historical invoice, image multipart/revisions/cleanup, scoped campaign scheduling, empty exports and campaign/channel replay. HTTP pairing changes only generated fixture ID paths and test values where the two stores legitimately generate different identifiers or tokens. Assertions exercise relevant JSON, binary headers, BDT, stock balances, aggregate histories and side-effect preservation. The 22 MongoDB order workflow tests also passed on a targeted rerun after the final shared formatter change. An initial test run exposed fixture problems. Results above are the corrected verification.

## Verification layers

| Check | Result |
| --- | --- |
| Registered methods and paths | PASSED. Actual Express runtime yields 69 distinct explicit methods/paths for MongoDB and isolated PostgreSQL |
| Frontend and design preview TypeScript, backend TypeScript and foundation fixture TypeScript | PASSED |
| Backend compile and frontend production build | PASSED. Vite emitted library freshness and JS chunk-size warnings |
| Foundation ESLint, whitespace and preview-isolation checks | PASSED. Existing Windows line-ending conversion notices are informational |
| Local Chromium | PASSED against the operational MongoDB application. Storefront, sign-in, cart reload, checkout, staff verification, paid cancellation, stock restoration and disabled public booking with staff campaign verification were exercised |
| PostgreSQL-backed operational browser, hosted origins, real asset/provider behavior, data migration, owner UAT and production cutover | UNVERIFIED. See the integration and authorization gates in the readiness report |

## Downloads and measured volume

Both shop responses returned PDF bytes, eligible owners/staff only, with matching total ৳160, product sales ৳90 and delivery ৳70 in test fixtures. An historical paid cancellation separately demonstrates original quantity 2, regular unit amount ৳85, selling unit amount ৳72.50, subtotal ৳145, delivery ৳60 and total ৳205. The documents were rendered to inspect Bengali and English labels, BDT symbols, status, variant label and wrapped details. The campaign ticket shows the synthetic booked date and Dhaka reporting time. The XLSX HTTP fixture was downloaded and opened with ExcelJS. The CSV fixtures exercise headers, BOM, campaign/filter scope and Bengali text.

The final 3,000-row formatter run retained Bengali text, literal phone text, numeric payment values, Dhaka time and spreadsheet formula escaping. It measured 53 ms for CSV and 3.00 seconds for XLSX, with 419,264 and 224,383 output bytes. Process heap increased by about 50.0 MB and RSS by about 73.0 MB at the observed sampling points. A prior local run measured 36 ms and 1.41 seconds. These were buffered formatter timings and memory deltas, separate from HTTP/database time, peak memory and hosted load. The existing SQL plan tests show representative index use and sort behavior. Large concurrent export limits remain a 3B.6C certification item.

Buffered exports remain suitable for the single local workload measured here. For deployment, measure realistic request concurrency and worker memory under D08/D13. Add an approved concurrency or size limit, or move to streaming/paged reads if workbook construction and response buffers exceed the approved memory or latency budget. The 3,000-row fixture sets no hosted threshold.

## Implementation footprint

| Paths under the repository | Reason |
| --- | --- |
| server/src/db/postgres/sales/checkout.ts, reads.ts, recovery.ts, workflow.ts | Public order ID validation, safe owned recovery and staff hold indicators |
| server/src/db/postgres/commerce/cart.ts and catalogue.ts | Cart recovery flag and revision-aware image changes |
| server/src/db/postgres/assets/lifecycle.ts | Staff-scoped public draft key lookup |
| server/src/db/postgres/sales/documents.ts and server/src/services/pdf.service.ts | Authorized PostgreSQL invoice rendering and shared readable wrapping |
| server/tests/postgres/contractHttp.ts and contractRouteInventory.ts | Reusable local HTTP harness and runtime Express registration inspection |
| server/tests/postgres/phase6a inventory, HTTP and export specs, and server/package.json | New focused regression and run command |
| docs/upgrade/phase-03b-06a, phase-03b-06-parity-backlog.md, PRIYOPET_IMPLEMENTATION_TRACKER.md | Contract inventory, findings, artifacts and cross-phase handoff |

No schema migration or new deployment configuration is required for this phase. The four earlier PostgreSQL schema/domain foundations and their migration files were used in synthetic test schemas.

[Synthetic artifacts](artifacts/README.md)
