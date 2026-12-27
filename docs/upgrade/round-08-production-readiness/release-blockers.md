# Release blockers and approvals

| Severity | State | Evidence or action required |
| --- | --- | --- |
| CRITICAL | Awaiting external configuration and authorization | Choose hosting, TLS, PostgreSQL endpoint and separate staging and production roles. Verify the release startup gate, actual database grants, MFA enrollment/recovery and a supervised rollback before authorized cutover. D02, D08, D14, D22a. |
| CRITICAL | Failed native restore prerequisite | The local server distribution lacks `pg_dump` and `pg_restore`. The synthetic logical restore passed. Prove a native archive, independent encrypted copy, object manifest and restore under the chosen host and backup credentials. D08, D10, D14. |
| CRITICAL | Awaiting verification | Complete full owner-approved UAT and the compatible V1 two-week staff trial. Finish cutover and actual failback with representative data and reconcile writes after cutover. D08, D13, D14. |
| HIGH | Awaiting owner decision and implementation | Approve historical lot resolution, returned stock disposition, partial and repeat dispensing, refunds, credits, reversals, recognition and commission/rounding. Finish corresponding exception and correction workflows. D05–D07, D17–D21. |
| HIGH | Awaiting owner decision and implementation | Decide shared contacts and the authorized privacy export, erasure, retention and safe disposal of documents and audit evidence. Contact-only release and limited minimization exist. D03, D10, D15. |
| HIGH | Awaiting owner decision | Approve clinical rules, emergency authorities, consent/signature wording, per-class file limits, alert escalation, document revisions and QR audience. Confirm the classification of guardian-reported intake concerns. D04, D10, D11, D15–D17, D22b. |
| HIGH | Awaiting external configuration | Clinic-owned Meta app, number, approved templates, scoped token and webhook secrets; TLS SMTP or transactional sender; SMS gateway account, sender and signed callback. Local transport doubles exercised core logic. Final production dispatch, vendor callbacks and offsite alerting remain unverified. D09, D23. |
| HIGH | Awaiting external configuration | Private S3-compatible gateway, scoped identities, an encrypted independent backup destination and named operator. Define monitoring alerts, redaction, retention and incident ownership. D08, D10, D23. |
| MEDIUM | Partially implemented | Route field/validator and error parity, complete mutation audit coverage, protected access review and operational handoff. Some role/language copy, PDF print review and hosted refresh remain open. D02, D10–D13, D23. |
| MEDIUM | Awaiting verification | Recheck latency, realistic file sizes, large export memory, supported physical devices and approved dashboard freshness on authorized staging. D12, D13. |
| LOW | Optional refinement and future scope | Approved demonstration product assets, layout polish and bundle splitting. D01 and D24 retain the separate expansion scope. |

Use the [owner questions](../round-07-feature-completion/owner-questionnaire.md) and [external account checklist](../round-07-feature-completion/external-services.md) for the original decision details. Keep sensitive features disabled before their own approval. A successful local fixture does not authorize policy activation or deployment.
