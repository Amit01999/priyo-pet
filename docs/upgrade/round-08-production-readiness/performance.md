# Local performance

AC-02 was exercised through the actual receptionist directory using 12,000 synthetic clients and 12,000 pets on the guarded PostgreSQL instance. Six inputs covered English and Bengali client names, English and Bengali pet names, and normalized local and international Bangladesh phone numbers. Each input was sampled three times, from input event to expected result text and the next animation frame.

| Measurement | Result | Limit |
| --- | --- | --- |
| Directory input to rendered result | 18 samples, 22–229 ms, median 34 ms; all under 1 second | Same-machine warm Chromium, sequential, indexed synthetic data. |
| Registration with a photo and intake concern | 1.494 s from starting form entry to reload confirming both records | Scripted input and a one-pixel PNG. Human clinic entry, realistic file transfer and approved doctor alerts need separate timed acceptance. |
| Mobile dashboard width, 390 px | Administrator and manager originally overflowed 360 px; both measured zero after the grid and chart sizing fix | Chromium viewport emulation. Physical devices and assistive technology still need review. |
| PostgreSQL query planning | Existing 30-file database suite passed, including indexed client, catalogue, campaign and sale queries | Query-plan fixtures and actual directory timing measure different layers. Two concurrent receptionists were verified separately. |
| Large campaign export | 3,000 rows, 61 ms CSV and 4,837 ms XLSX; 49,985,536 bytes observed heap delta in the export fixture | Local buffered formatter timing. Hosted concurrency and memory limits remain open. |

The earlier query-plan suite reported a 74 ms complete read for a 6,000-product fixture and 1.202 ms database execution for the indexed sales summary. The directory stayed below the local target. No speculative index change was introduced. The release build still emits a large-bundle warning. Hosted connection sizing, load under simultaneous dashboards and worker activity, cold-cache behavior and staff-accepted freshness are unverified.

[Full browser timing observations](screenshots/round08-all.json) · [Responsive follow-up](screenshots/round08-admin.json) · [Database search plans](../phase-03b-01-artifacts/search-benchmark.md)
