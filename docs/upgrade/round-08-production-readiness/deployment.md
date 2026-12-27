# Deployment preparation

The candidate for PostgreSQL deployment uses the existing React SPA and Express API. The production frontend build uses a same-origin `/api` path. The API binds to loopback behind an HTTPS reverse proxy. The normal MongoDB start target continues to serve the operational platform. Switching the live application requires separate authorization.

## Build and package

Use a supported Node release and the repository lockfiles. Build from a reviewed source revision. On the build machine run:

```sh
npm ci
npm ci --prefix server
npm run build -- --mode postgres-release
npm run build --prefix server
```

Place frontend assets from root `dist/` under the configured web root. Preserve the backend bundle, npm runtime dependencies and non-compiled PDF/font assets referenced by the application. Keep `server/sql-workspace`, all five Drizzle migration directories and the migration scripts in the separate migration package. Exclude `server/postgres.local`, all local env files and synthetic data. The Vite development mode serves the design preview separately. The release application leaves the preview and development API documentation disabled.

## Database commissioning

1. Obtain the approved staging or production database, domain, TLS material and isolated operational accounts. Provision `priyopet_release` with UTF-8, the approved locale, `pg_trgm` and `btree_gist`. Use separate database identities in each environment.
2. Create two login roles with generated passwords from the secret store. Give `priyopet_release_migrator` connection and schema creation rights in the approved database. Give `priyopet_release_runtime` connection and only the privileges required for runtime work. Neither role should have cluster admin or bypass privileges. The runtime role must have no membership in the migration owner role.
3. Have the hosting administrator create `priyopet_environment.release_identity(profile text PRIMARY KEY CHECK (profile IN ('staging','production')))` and insert the single approved profile. Grant both roles schema usage and SELECT on the marker. Retain marker write privileges only for the administrator. Revoke excessive defaults from PUBLIC. The application checks the realm of the database, role, TLS session and migration markers before serving.
4. Load the dedicated migrator configuration. Run `npm run pg:release-migrate --prefix server -- inspect`. Review the output. Use `apply` only after authorizing the target value in `PRIYOPET_RELEASE_MIGRATION_APPROVED`. The guarded order is foundation, identity, commerce, sales, campaign/assets and workspace. Apply [the runtime grants](../../../server/postgres/release-grants.sql) as the migrator in the approved database with the SQL client's stop-on-error option. Verify the permissions and role separation in staging. These are initial application grants. Further least-privilege review is required before production.
5. After separately approved import and reconciliation, establish named privileged accounts and enroll MFA. Keep recovery gated until the clinic approves proof and delegated recovery. Production readiness rejects the synthetic account domain used by the fixtures. The migration path does not create operator accounts automatically.

## Start, observe and recover

Configure [the candidate service environment](../../../server/postgres/release.env.example) and [the Nginx example](../../../server/postgres/nginx.release.example.conf). Use separate service identities for migrations, API and backup. Run `npm run start:postgres-release --prefix server` under the chosen supervisor. Overwrite the forwarded scheme and client IP headers at the proxy. Keep 4410 inaccessible to the public and restrict listener access on the host. Verify through HTTPS that readiness returns 200, staff/customer cookies are distinct and Secure, and admin MFA is enforced. Use a staged restart to verify graceful shutdown and bring-up.

The scheduler entry point `npm run start:postgres-scheduler --prefix server` uses the same TLS database checks and requires independent activation. It runs existing maintenance and queue scheduling. Provider dispatch is still restricted to the local sandbox worker; the release profile has no live transport or webhook enablement. Keep external notification and private document delivery activation gated. Confirm alarm routing from the protected operations screen and redacted process logs. Avoid URL paths, query strings, message bodies, file payloads and credentials in operator log sinks.

Nightly backups need the selected PostgreSQL archive binaries, encryption, separate approved storage, 30-day retention and a monthly restore drill. Validate private file and database consistency. The existing backup command uses guarded local targets. The hosted backup job and private object retention require staging verification using the chosen host and approved backup identity. The browser and data restore rehearsals never connect to that host.

Deploy from reversible versioned artifacts. Keep database and asset backup manifests, the prior build and write-freeze evidence. Keep MongoDB authoritative until approval and reconciliation. After post-cutover writes, run a difference inventory and reconcile through reviewed data mappings before changing authority again. An older snapshot alone cannot represent new orders, visits, payments or stock movements. [Migration and rollback](migration-and-restore.md)

## Configuration checklist

| Control | Required setting or approval |
| --- | --- |
| Host and profile | `NODE_ENV=production`, authorized `PRIYOPET_RELEASE_ENABLED=1`, `PRIYOPET_RELEASE_PROFILE`, HTTPS `PRIYOPET_RELEASE_ORIGIN` and matching reverse proxy. |
| Database | Secret `PRIYOPET_RELEASE_DATABASE_URL`, selected CA in `PRIYOPET_RELEASE_DATABASE_CA_FILE`, approved runtime grants and marker, pool sized for the service count. `PRIYOPET_RELEASE_MIGRATOR_URL` belongs to the migration process. |
| Sessions and MFA | Independent 32-byte hex access and MFA encryption keys. Keep keys stable across restarts, record the approved recovery and rotation plan, and enroll named admin/superadmin accounts. |
| Shop and campaign | Approve the manual merchant number before enabling checkout. Campaign booking requires the API and build switches, an explicit registration window and synthetic-first acceptance. |
| Release integrations | See the [dependency checklist](release-blockers.md) for approved policies, provider accounts, file limits, backup, monitoring and staff acceptance. |
