# Verification

## Automated suites

| Suite | Passed | Failed | Scope |
| --- | ---: | ---: | --- |
| Existing Express and MongoDB | 129 | 0 | 20 files covering existing authentication, campaign, product, image, order and checkout regressions on isolated MongoDB. |
| Existing React | 40 | 0 | Existing authentication state, cache and checkout component checks, plus accumulated frontend coverage. |
| Existing PostgreSQL | 184 | 0 | 30 files covering compatibility, migrations, authorization, scheduling conflicts, catalogue, payments, stock and recovery under the guarded test profile. |
| Round 8 PostgreSQL workflows | 13 | 0 | Tests using the actual HTTP app and database on the isolated Round 8 cluster. |
| Round 8 release configuration | 11 | 0 | Explicit profile, HTTPS origin and database target checks, distinct keys and disabled fixture configuration. |
| Round 8 OpenAPI follow-up | 1 | 0 | The mounted operations in the tested profile have explicit success responses. The campaign export retains its validated filters and declares CSV/XLSX and the attachment header. |
| **Recorded baseline and new totals** | **378** | **0** | Counts are unique tests. |

Machine-readable Vitest reports are in the ignored local directory `server/postgres.local/` as `round08-backend-results.json`, `round08-pg-results.json`, `round08-final-results.json` and `round08-openapi-results.json`. The final frontend run also passed all 40 tests. A first Round 8 extension run exposed a collision when a preventive regimen name was reused. Using per-run generated names corrected the fixture, and the extended suites passed with the original assertions. A Windows subprocess restriction initially prevented Vitest configuration loading.

## Workflow and security evidence

| Area | Observed result | Open acceptance |
| --- | --- | --- |
| Identity and funding scope | Isolated local staff and customer sessions, MFA challenge and recovery primitives from the existing suite, ownership checks, role denials, release proxy HTTPS requirement, Secure realm cookie and blocked mismatched origins. Reception could see its own eligible balances and was denied unrestricted finance, costs and commissions. | Verify MFA enrollment, recovery ceremony, role grants and fail-closed access on the chosen host. |
| Clinic and files | Multiple pets, normalized duplicate phone warning, attributable intake concern, conditional rescheduling and one winner across two receptionist accounts competing for a doctor slot. Doctor attribution, restricted clinical records, MIME/size constraints and private photo lifecycle passed. | Clinical rule, consent, alert, and medical file policy sign-off. |
| Prescriptions and documents | Synthetic dose-rule review, both issued versions preserved, Bengali font evidence, superseded QR response, authenticated documents and authorized private email attachment delivery via a local transport double. | Clinician, physical print and QR audience approval, plus authorized provider sandbox delivery. |
| Inventory and finance | Lot conversion, FEFO, quarantine, issued invoice replay, partial receipt, return/refund separation, scoped outstanding balances, historical lot exceptions, commission and drawer close matched nonzero independent expectations. | Corrections, post-close adjustments, disposition and recognition policy. [Reconciliation](reconciliation.md) |
| Communications | Reminder offers seven and one days before due date at Dhaka 09:00, per-run idempotency, consent checks at dispatch, STOP, fallback, duplicate callbacks, uncertain attempts and the manager-only low-stock and expiry digest. Test doubles handled deliveries. | Real provider configuration, callback verification and clinic-approved messaging policies. |
| Migration and recovery | Guarded migration replay and compatibility tests passed. Synthetic logical fixture restore matched all checked business tables and reported divergence after new writes. | Native archive tools, independent hosted backup and actual failback. [Restore evidence](migration-and-restore.md) |

## Chromium review

Independent synthetic sessions for Super Admin, Administrator, Doctor, Receptionist, Manager and Customer rendered their assigned dashboards at 1440, 768 and 390 pixels. A doctor’s manager finance view was unavailable. Administrator and manager originally overflowed a 390-pixel viewport by 360 pixels. After changing the dashboard grid and chart sizing, both roles measured zero overflow at all three widths. The synthetic campaign accepted a valid submission as pending payment after displaying validation for an invalid attempt. Registration with a private photo and a guardian-reported intake concern survived reload. The directory met the local one-second goal on 12,000 clients and 12,000 pets.

The Chromium JSON files record DOM observations and timings. Browser automation sampled these workflows and viewport widths. Separate approval still covers physical devices, keyboard and assistive use throughout, manual two-minute registration, print, hosted behavior and the two-week staff trial. [Browser measurements](performance.md)

## Build and operational checks

- The frontend TypeScript check, the backend TypeScript build, the PostgreSQL foundation type check, and the same-origin frontend `postgres-release` build passed.
- A release artifact scan confirmed functional staff workspace assets and found no isolated endpoint URLs, demo credentials or design preview files. The frontend still warns about bundle size and stale Browserslist data.
- Root ESLint and foundation ESLint passed after fixing TypeScript declarations, the Tailwind import and unused bindings in the OpenAPI generators. The demo fixture script now types its cached and API response data.
- Loopback HTTP requests to the review frontend, API and separate design preview returned 200. The refreshed review API listed 247 operations and 247 explicit success responses, up from 239, with 93 validator-derived requests. No hosted checks, real messages, actual payments or production operations were attempted.

See the [deployment runbook](deployment.md), [release blockers](release-blockers.md) and [individual requirement evidence](requirement-completeness.md).
