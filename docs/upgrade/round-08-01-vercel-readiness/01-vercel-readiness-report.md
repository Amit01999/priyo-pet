# PriyoPet Round 8.1 readiness

The candidate runs the existing React site and Express API in two Vercel projects. The PostgreSQL profile uses Neon and same-origin routing. Vercel's hosted Git, domain, database and routing configuration still require review. MongoDB Atlas continues serving the operational platform.

The repository retains 86 requirement and acceptance IDs, 12 baseline protections and 24 owner decisions. The Round 8 matrix has 37 implemented records awaiting complete verification, 22 partial, 12 awaiting verification, five awaiting an owner decision, five awaiting external configuration and five future. Round 8.1 records specific engineering and test progress without changing the unresolved acceptance gates.

Round 8.1 passed 392 automated tests. The isolated review frontend and API remain running. The public production frontend's JavaScript identifies `https://priyo-pet-zv4p.vercel.app/api` as its API base. The candidate uses an explicit Vercel profile, pooled Neon runtime, separate direct migration credentials, mandatory privileged MFA, signed private upload intents and authenticated finite job execution. The native archive and extended synthetic rollback comparison passed.

| Decision | Result |
| --- | --- |
| GitHub development branch push | GO after reviewing the staged file list and confirming the configured Production branch of each Vercel project. The current task did not push. |
| Vercel Preview deployment | The synthetic Neon database is commissioned and the built application passed local HTTPS checks against it. Configure the two protected Preview projects and verify hosted routing, cookies and files before Preview acceptance. [Neon staging evidence](05-neon-postgresql-setup.md) |
| Production migration and launch | NO-GO. Finance/privacy and other application gaps, hosted recovery, authorized reconciliation and staff/owner acceptance remain. |

- [Hosting inventory](02-existing-hosting-inventory.md)
- [Frontend Vercel settings](03-frontend-vercel-settings.md)
- [Backend Vercel settings](04-backend-vercel-settings.md)
- [Neon setup](05-neon-postgresql-setup.md)
- [Environment variables](06-environment-variables.md)
- [Development branch review](07-github-branch-and-push.md)
- [Preview setup](08-vercel-preview-deployment.md)
- [Backups and synthetic migration](09-mongodb-backup-and-migration.md)
- [Production cutover and recovery](10-production-cutover-and-recovery.md)
- [Integration credentials and owner decisions](11-external-services.md)
- [Open implementation and release blockers](12-release-blockers.md)
- [Verification results](13-verification-results.md)
