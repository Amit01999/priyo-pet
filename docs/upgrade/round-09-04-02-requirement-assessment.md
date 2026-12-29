# Round 9.4.2 engineering and operational assessment

This register carries forward all 86 IDs, the 12 baseline protections and the 24 owner decisions. Rows with new or remaining evidence include the current source gap. Unchanged rows retain the previous assessment and the original tracker evidence. Treat platform-wide completion separately from successful local and Preview checks.

The current totals are 62 engineering-complete IDs, 19 partial IDs and five deferred IDs. Production status remains subject to the separate release gates.

See the [release evidence and operator handover](round-09-04-02-readiness.md), [implementation tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md) and [owner decision register](phase-03a-v2/09-owner-decisions.md).

| ID | Engineering | Operational | Evidence or remaining work |
| --- | --- | --- | --- |
| PP-01 | Partial | Requires production migration | Variant selection is now reflected in storefront, cart and new order snapshots. Existing suite covers clinic and shop paths. The production migration and end-to-end owner UAT remain open. |
| PP-02 | Partial | Requires verification | Staff and customer sign-in and new settings controls now offer Bengali and English. Existing documents retain their approved bilingual layout. A complete screen, validation, provider template and PDF language review remains open. |
| PP-03 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-04 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-05 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-06 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-07 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-08 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| PP-09 | Partial | Requires verification | Legacy notification events now log fixed failure categories without provider text, recipient details or rejection reasons. Appointment policy and signature versions have attributed audit events. Full table and field-level audit coverage review remains open. |
| PP-10 | Partial | Requires verification | New appointment policy and asset workflows improve the core platform. The outstanding P1/P2 items listed here still require engineering, integration or policy before owner acceptance. |
| PP-11 | Missing | Requires owner approval | Deferred by the requirements. Excluded from current scope. |
| PP-12 | Partial | Requires production migration | Signature versions and issued prescription evidence have new relational tables, constraints and restricted grants. Restore checks cover custody data and the signature versions. Source provenance and full field-level parity remain open. |
| PP-13 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-14 | Complete | Requires external credentials | Implemented evidence and acceptance remain in the original tracker. |
| PP-15 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-16 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-17 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-18 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-19 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-20 | Complete | Requires administrator configuration | Implemented evidence and acceptance remain in the original tracker. |
| PP-21 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-22 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-23 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-24 | Complete | Requires administrator configuration | Implemented evidence and acceptance remain in the original tracker. |
| PP-25 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-26 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-27 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-28 | Partial | Requires administrator configuration | Inventory and stock movement tests passed against PostgreSQL fixtures. Cross-channel disposition parity and mapped historical stock evidence remain open. Keep D05 and D20 approvals. |
| PP-29 | Complete | Requires administrator configuration | Implemented evidence and acceptance remain in the original tracker. |
| PP-30 | Complete | Requires external credentials | Implemented evidence and acceptance remain in the original tracker. |
| PP-31 | Partial | Requires owner approval | Super Admin can configure four appointment events with approved bilingual templates. Synthetic tests cover opt-in gating, revision invalidation, deduplication and Dhaka scheduling. Clinical text approval and provider delivery for the complete preventive and document catalog remain open. |
| PP-32 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-33 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-34 | Partial | Requires external credentials | Standard email/WhatsApp delivery, callback and fallback paths already exist in source. New appointment rules consume the same dispatch safeguards. The chosen SMS vendor, its production adapter evidence and approved templates and recipients remain open. See D09. |
| PP-35 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-36 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-37 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-38 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-39 | Partial | Requires verification | Open billing views poll cash, receipts and invoice lists using the existing role-scoped refresh interval. Cash and commission pages display the last successful Dhaka refresh. Approved recognition, card coverage and measured owner freshness targets remain open. |
| PP-40 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-41 | Partial | Requires owner approval | Existing grouping, CSV/PDF exports, paid cancellation distinction and known-cost details passed tests. Complete cross-channel adjustment and cost-reversal semantics and net margin reconciliation require more work and D06, D18, D20 and D21. |
| PP-42 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-43 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-44 | Complete | Requires external credentials | Implemented evidence and acceptance remain in the original tracker. |
| PP-45 | Partial | Requires external credentials | Gallery photo assignment follows stable SKU IDs. Doctors can manage their own private signature images and explicitly attach a version to an issued PDF. The private B2 adapter verifies bytes and signs the exact version in mocked tests. Signature policy approval, B2 Preview verification, separate bucket retention and legacy image exceptions remain open. |
| PP-46 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| PP-47 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-48 | Partial | Requires owner approval | Native rehearsal restored 129 tables, 32,400 rows, 68 private files and two signature versions to a new loopback target. Rollback comparison found no divergence. The independent offsite store, automated retention proof, B2 recovery and recurring owner-approved restores remain open. |
| PP-49 | Partial | Requires owner approval | Existing linked profile and case-based contact release and minimization flows remain. More comprehensive policy-scoped export/erasure and linked-account disposition still require implementation and D10 approval. |
| PP-50 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| PP-51 | Partial | Requires owner approval | Existing family warnings and exact canonical-phone search remain verified. A durable shared-number approval workflow and enforcement policy are still open under D03. |
| PP-52 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-53 | Complete | Requires administrator configuration | Implemented evidence and acceptance remain in the original tracker. |
| PP-54 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-55 | Complete | Requires administrator configuration | Implemented evidence and acceptance remain in the original tracker. |
| PP-56 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-57 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-58 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| PP-59 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-60 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| PP-61 | Partial | Requires owner approval | Existing staged intake, authorization and posted reversal paths remain. Cross-channel credit/refund parity, exact return disposition and owner-approved stock re-entry remain open. |
| PP-62 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-63 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| PP-64 | Complete | Requires external credentials | Implemented evidence and acceptance remain in the original tracker. |
| PP-65 | Partial | Requires owner approval | Existing reports and frozen historical rate evidence remain. The commission report now shows last successful Dhaka refresh. Append-only corrections and approved basis/payout rules remain open under D21. |
| PP-66 | Partial | Requires verification | Native combined recovery, sanitized legacy notification diagnostics and rollback checks are in place. Independent backup automation and monitored escalation drills remain open. |
| PP-67 | Partial | Requires verification | OpenAPI now uses the actual PostgreSQL catalogue validators and documents appointment policies, doctor signature configuration and prescription signature selection. Complete negative and conditional coverage and owner access review remain open. |
| PP-68 | Partial | Requires owner approval | Operator handover and reproducible artifact commands are documented in this round. Account ownership, approved transfer, licenses, independent build/restore and acceptance remain open under D23. |
| PP-69 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| PP-70 | Missing | Requires owner approval | Deferred by the requirements. Excluded from current scope. |
| PP-71 | Missing | Requires owner approval | Deferred by the requirements. Excluded from current scope. |
| PP-72 | Missing | Requires owner approval | Deferred by the requirements. Excluded from current scope. |
| PP-73 | Missing | Requires owner approval | Deferred by the requirements. Excluded from current scope. |
| AC-01 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-02 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-03 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| AC-04 | Complete | Requires external credentials | Implemented evidence and acceptance remain in the original tracker. |
| AC-05 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-06 | Complete | Requires external credentials | Implemented evidence and acceptance remain in the original tracker. |
| AC-07 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-08 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-09 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-10 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-11 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
| AC-12 | Complete | Requires owner approval | Implemented evidence and acceptance remain in the original tracker. |
| AC-13 | Complete | Requires verification | Implemented evidence and acceptance remain in the original tracker. |
