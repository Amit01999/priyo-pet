# Migration, restoration and rollback

| Gate | Local evidence | Remaining |
| --- | --- | --- |
| Fresh database | Separate PostgreSQL 18.7 test instances on 55434 and 55435, confirmed loopback test identity. Foundation, identity, commerce, sales, campaign/assets and workspace migrations ran in order. Workspace replay preserved stored checksums. | Commission the TLS staging roles and apply the same order under the separate migration owner. |
| Conversion and parity | Existing HTTP and importer tests used generated MongoDB documents and compared customer/staff identity, hashes, cart, catalogue, payment history, campaign slots, exports and asset relationships. Fixture code retains legacy IDs and holds ambiguous records. | One complete owner-approved staging snapshot, measured conversion runtime, interrupted full import/resume and manual checks for unresolved evidence. |
| Backup and restore | `round08-recovery.ts` used a read-only repeatable snapshot and restored 350 records across 122 tables and six schemas into a separately initialized target. Business table fingerprints matched, including two private file payloads and one invoice. Applied migration timestamps were compared by version name and checksum. | Native PostgreSQL archive rehearsal, independent hosted copy, private object backup/restore and approved RPO/RTO. |
| Rollback | Dry comparison before post-snapshot writes showed no differences. New synthetic writes caused the same check to refuse blind rollback and list changed tables. | Rehearse actual failback and forward reconciliation of new payments, appointments and inventory. No production write replication was exercised. |

## Reproduce the isolated checks

Use the existing local PostgreSQL binary directory with `server/postgres/local.ps1`. The two Round 8 names use `-Target test -Instance round08-integration -Port 55434` and `-Target test -Instance round08-restore -Port 55435`. The restore command requires a marker-checked source with the integration fixture and a separate empty destination. Preserve the current restore reference.

Run `npm run pg:round08-recovery --prefix server` with the dedicated source in `POSTGRES_TEST_DATABASE_URL`, destination in `PRIYOPET_ROUND08_RESTORE_URL` and archive binaries in `PRIYOPET_SQL_ARCHIVE_BIN`. The command defaults to inspection. `restore-test` requires both native executables and explicit `PRIYOPET_ROUND08_RESTORE_APPROVED=1`. The embedded distribution available here supplies the SQL server without those executables. The `restore-fixture` command snapshots typed rows and reapplies the checked schemas, then compares records before reporting success. It is fixture-only. The snapshot files live under the ignored local archive directory. Reusing a nonempty destination is rejected. `rollback-check` reports table drift without changing either database.

Use the approved [data mapping and validation plan](../phase-03a-v2/07-migration-and-compatibility.md) for staging import. Retain source timestamps, original references, ordered movement journals and held checkouts until validated. No automatic merge, FEFO allocation or refund reconstruction is justified by an absent historical record.

## Cutover boundary

Require owner authorization, verified native backups, isolated signed reconciliation, recorded migration versions and tested operational recovery before staging a cutover. Freeze writes during the authoritative transfer. After new writes, preserve the delta separately with original business keys and audit evidence, then reconcile or forward-fix before choosing a rollback. Keep both histories available for authorized investigation. [Deployment instructions](deployment.md)
