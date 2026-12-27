# PriyoPet Round 8 release readiness

**Staging: CONDITIONAL GO** for a synthetic-only rehearsal after the staging database identity, TLS, runtime grants, MFA and restore prerequisites are checked. **Production: NO-GO.** MongoDB remains the operational authority until an explicit cutover decision.

The review retained 86 requirement and acceptance IDs, 12 baseline protections and 24 owner decisions. The original V2 guide governs revisions; compatible V1 rules still apply. Tested workflows and open implementation work are recorded separately.

The recorded local runs passed 378 unique tests with zero failures. The matrix retains 22 partially implemented requirements. The remaining approvals, production-dependent evidence and unfinished code are identified by requirement.

- [Individual requirement and acceptance evidence](requirement-completeness.md)
- [Tests, workflows and security evidence](verification.md)
- [Performance measurements](performance.md)
- [Financial and inventory reconciliation](reconciliation.md)
- [Migration, restoration and rollback](migration-and-restore.md)
- [Deployment instructions and environment checklist](deployment.md)
- [Release blockers, owner decisions and external configuration](release-blockers.md)

The [local review app](http://127.0.0.1:5176), [API readiness](http://127.0.0.1:4406/api/readiness) and [design reference](http://127.0.0.1:5187/design-preview) are separate from the synthetic browser rehearsal. Migration 0033 adds an attributable intake report visible at registration and during clinical review. The approved doctor alert remains a separate workflow. Round 8 also corrected measured mobile dashboard overflow and added a gated PostgreSQL release path.
