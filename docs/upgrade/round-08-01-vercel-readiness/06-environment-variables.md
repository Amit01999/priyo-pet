# Environment variables

Provide secret values through the approved secret store. A Vite variable is public. Keep the existing Mongo production variables in their existing project environment and avoid exporting them into Preview.

| Variable | Where and when | Value source | Secret |
| --- | --- | --- | --- |
| `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL` | Both projects, Vercel system variables | Enabled Vercel system environment | No |
| `VITE_API_BASE_URL` | Frontend legacy Production, required for its live API | Confirmed Mongo-backed API base | No |
| `PRIYOPET_WEB_RELEASE_PROFILE` | Frontend Preview required, PostgreSQL Production required | `staging` or `production` | No |
| `PRIYOPET_WEB_API_ORIGIN` | Frontend PostgreSQL builds required | Pinned corresponding backend HTTPS origin without `/api` | No |
| `PRIYOPET_WEB_API_BYPASS` | Frontend Preview required | Separate backend Preview's Vercel protection bypass token | Yes |
| `VITE_PRIYOPET_RELEASE_CAMPAIGN_BOOKING` | Frontend PostgreSQL Production optional | Approved public switch, default closed | No |
| `PRIYOPET_VERCEL_DATASTORE`, `PRIYOPET_RELEASE_ENABLED`, `PRIYOPET_RELEASE_PROFILE` | Backend Preview and PostgreSQL Production required | `postgres`, `1`, matching `staging` or `production` | No |
| `PRIYOPET_RELEASE_ORIGIN` | Backend Preview and PostgreSQL Production required | Exact frontend HTTPS origin | No |
| `PRIYOPET_NEON_RUNTIME_URL` | Backend Preview and PostgreSQL Production required | Approved pooled Neon URL with limited runtime login | Yes |
| `PRIYOPET_NEON_RUNTIME_HOST` | Backend Preview and PostgreSQL Production required | Pinned pooled hostname for this environment, checked before opening a connection | No |
| `PRIYOPET_NEON_POOL_MAX` | Backend optional | Integer 1–8, default 3 | No |
| `PRIYOPET_SQL_ACCESS_KEY`, `PRIYOPET_SQL_MFA_KEY` | Backend Preview and PostgreSQL Production required | Independently generated 32-byte hex keys, unique per environment | Yes |
| `PRIYOPET_RELEASE_MERCHANT`, `PRIYOPET_RELEASE_CAMPAIGN_BOOKING` | Backend PostgreSQL Production optional | Approved manual merchant account and independent booking switch. Keep absent or closed in Preview | Merchant is public business information |
| `PRIYOPET_SQL_BACKGROUND_APPROVED`, `CRON_SECRET` | Backend optional in Preview and PostgreSQL Production | `1` plus generated bearer token at least 32 characters. Preview uses manual synthetic invocation | Token is secret |
| `PRIYOPET_RELEASE_DATABASE_PROVIDER`, `PRIYOPET_RELEASE_PROFILE`, `PRIYOPET_NEON_MIGRATION_HOST` | Migration CLI required for Neon | `neon`, named target and approved direct host | No |
| `PRIYOPET_RELEASE_MIGRATOR_URL` | Migration CLI required | Separate direct schema owner URL from secret store | Yes |
| `PRIYOPET_RELEASE_MIGRATION_APPROVED` | Migration CLI apply only | Exact approved profile | No |
| `PRIYOPET_PROVISION_APPROVED`, `PRIYOPET_PROVISION_ADMIN_NAME`, `PRIYOPET_PROVISION_ADMIN_EMAIL`, `PRIYOPET_PROVISION_ADMIN_PASSWORD` | Separate first-operator CLI apply only | Approved profile and generated operator credentials. Use the same release database settings and profile as the target backend | Password is secret |
| `PRIYOPET_STAGING_FIXTURE_APPROVED_SHA256` | Synthetic-only staging import | Digest returned by the local fixture inspection | No |
| `PRIYOPET_NEON_BACKUP_URL`, `PRIYOPET_NEON_BACKUP_HOST`, `PRIYOPET_BACKUP_APPROVED` | Authorized external backup runner | Direct read-only backup URL, approved host and exact profile | URL is secret |
| `PRIYOPET_BACKUP_DIRECTORY`, `PRIYOPET_BACKUP_PG_DUMP`, `PRIYOPET_BACKUP_AGE`, `PRIYOPET_BACKUP_AGE_RECIPIENT` | Authorized external backup runner | Private work directory, native client and age executable paths, public encryption recipient | No |
| `PRIYOPET_BACKUP_S3_BUCKET`, `PRIYOPET_BACKUP_S3_REGION` | Authorized external backup runner | Separate retention bucket ending in the profile and `-backup`; use runner IAM credentials | No |
| `PRIYOPET_PRIVATE_UPLOADS_APPROVED`, `PRIYOPET_PRIVATE_UPLOAD_BUCKET`, `PRIYOPET_PRIVATE_UPLOAD_REGION` | Backend optional | Authorized private AWS S3 temporary bucket with matching `-staging` or `-production` suffix | No |
| `PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY`, `PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY` | Backend required for optional direct upload | Limited signer and fetch identity for that bucket prefix | Yes |
| `PRIYOPET_SQL_DOCUMENT_POLICY` | Backend optional | Owner-approved JSON per document class. Local pet photo rule remains 5 MiB | No |
| `POSTGRES_DATABASE_URL`, `POSTGRES_TEST_DATABASE_URL` | Local application or tests respectively | Guarded loopback development and test connections | Yes |
| `PRIYOPET_SQL_ISOLATED` | Local development only | `1` in approved isolated launcher | No |

Legacy backend settings are documented in `server/.env.example`. Consult [provider settings](11-external-services.md) for optional production integrations and [Neon setup](05-neon-postgresql-setup.md) for the migrator. Keep real payment, document, finance, dispensing and reminder activation under their existing separate approval flags.
