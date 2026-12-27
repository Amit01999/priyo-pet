# Neon PostgreSQL setup

## Commissioned staging database

Neon CLI verified PostgreSQL 18 in project `priyopet-staging` (`still-rice-70119577`), organization `org-empty-wind-25108343`. Its default branch is `production` (`br-gentle-recipe-bo5gm0mx`). This branch is inside the isolated staging project. PriyoPet's live application continues to use MongoDB Atlas.

The Postgres-only policy was applied to that branch. The dry run and deploy both found the branch already matched the policy. The application database `priyopet_release` has the `staging` identity marker, separate runtime and migration roles, and `btree_gist` and `pg_trgm`. The migration chain ran in foundation, identity, commerce, sales, campaign/assets and workspace order. The runtime check counted 13 schemas, 130 tables, 304 indexes, 643 primary, foreign, check, unique and exclusion constraints, and 35 workspace migrations. No application index was invalid and no application constraint was unvalidated. The pooled runtime verified the 30-second statement, five-second lock and 35-second idle transaction limits.

The confirmed direct hostname is `ep-weathered-art-bo5debqz.c-11.us-east-2.aws.neon.tech`. The corresponding pinned runtime hostname is `ep-weathered-art-bo5debqz-pooler.c-11.us-east-2.aws.neon.tech`. The hostname validator accepts Neon's numbered compute-cluster label and still requires the exact configured runtime host. Database credentials and locally generated account secrets are under the ignored, access-controlled `server/postgres.local/neon-staging/` directory. The CLI and application use separate files in that directory.

Set the exact deployed frontend Preview origin for the backend Vercel Preview environment. The loopback test origin belongs only to local verification. Staging startup, schema application and both builds have been verified locally against Neon. Vercel deployment protection and the hosted frontend-to-backend path need their own check. [Preview deployment](08-vercel-preview-deployment.md)

The built application passed eleven HTTPS smoke checks against this database. All six generated roles signed in, both privileged roles completed MFA, and the checks covered dashboard and realm access, refresh rotation and logout. A catalogue product, cart, client, pet, doctor schedule, appointment and assigned consultation persisted. The database contains five synthetic staff accounts, one synthetic customer, zero orders and zero outbound message jobs. The Chromium customer check passed login, cart rendering and session restoration after reloading the page. The frontend credential scan passed.

The local review listener uses loopback port 5188 and the TLS server name `staging.priyopet.example.org`. Restart it from the workspace with `node.exe server/postgres.local/neon-staging/serve.mjs`. The workstation-only files are outside source control, and the verification client used the local certificate. Hosted Preview still needs its own hostname and protection configuration.

Use separate clean staging and production Neon branches or projects. Deploy the same PostgreSQL major as the rehearsal, PostgreSQL 18, where available and approved. A staging branch must contain only synthetic accounts and fixtures. Allocate separate access and MFA keys per deployment. Keep Atlas authority until cutover.

Using the direct TLS administrative URL, provision `priyopet_release`, installation of `pg_trgm` and `btree_gist`, and two restricted login roles `priyopet_release_migrator` and `priyopet_release_runtime`. Neither role should inherit `neon_superuser`, cluster privileges or each other's membership. Provision the `priyopet_environment.release_identity` marker with one row, either `staging` or `production`. Grant the two roles read-only access to that marker. Grant the migrator schema creation in the release database. Apply [runtime timeout settings](../../../server/postgres/neon-runtime-settings.sql) as the database owner and [runtime grants](../../../server/postgres/release-grants.sql) after schema creation as the migration owner. Review schema ownership, DML and restricted audit grants independently.

Use a Neon `-pooler` hostname with the runtime role and a direct hostname with the migrator. Pin the pooled hostname separately in `PRIYOPET_NEON_RUNTIME_HOST` so a connection string from a different branch fails before dialing. The runtime uses verified TLS with Node's trust store, up to three clients per warm function by default, a five-second connection timeout and Vercel pool attachment. The verifier checks the database marker, owners, extensions, installed migrations and PostgreSQL statement, lock and idle transaction deadlines. The runtime uses transaction-level application locks. Session-level migrations require the direct endpoint.

```powershell
$env:PRIYOPET_RELEASE_DATABASE_PROVIDER = 'neon'
$env:PRIYOPET_RELEASE_PROFILE = 'staging'
$env:PRIYOPET_NEON_MIGRATION_HOST = '<approved direct neon.tech hostname>'
# Inject PRIYOPET_RELEASE_MIGRATOR_URL through the secret store.
npm.cmd run pg:release-migrate --prefix server -- inspect
# Set PRIYOPET_RELEASE_MIGRATION_APPROVED=staging only after this destination is approved.
npm.cmd run pg:release-migrate --prefix server -- apply
```

The migrator defaults to inspection and compares both the approved direct hostname and database marker. It reuses existing Drizzle and workspace migrations with version checks. Use `sslmode=verify-full` or `sslmode=require` in the approved URL format. Configure actual staging and production runtimes separately. [Neon pooling](https://neon.com/docs/connect/connection-pooling) · [Neon extensions](https://neon.com/docs/extensions/pg-extensions)
