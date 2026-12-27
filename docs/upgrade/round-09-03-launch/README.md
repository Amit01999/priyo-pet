# Round 9.3 production preparation

## Execution checkpoint

The live website remains on the personal Vercel deployments and the MongoDB Atlas `priyopet` database. The live homepage, shop and API health endpoint returned HTTP 200 at the start of this round. GitHub `main` remains the legacy release branch. Its development ref has not been published. The GitHub CLI reports repository write access and zero Actions workflows, but it cannot read repository webhooks. The owner previously confirmed that the two personal Vercel Git connections were disconnected.

The new Free-plan Neon project `priyopet-production` (`gentle-pond-04205540`) was commissioned in `aws-us-east-2` with PostgreSQL 18, database `priyopet_production` and default branch `main` (`br-dark-sunset-bnlshru0`). The `production` branch of project `still-rice-70119577` remains the separate staging source. Runtime, read-only candidate, migration and backup credentials stay in the access-restricted workstation folder. The production schema was migrated on the empty target. No business records or synthetic accounts were imported into the production target.

The original `server/.env` was used in place through the native MongoDB client. It resolved to an Atlas SRV URI with the explicit database `priyopet` and 12 matching application collections. A live logical archive was encrypted with age and stored in the private workstation backup area. Source document and index counts did not change between the two inventories. This archive is for rehearsal. Counts alone cannot prove a consistent final snapshot while the live application is accepting writes.

## Current changes

- The Neon profile selects different staging and production database names. Protected Vercel Production Candidates use a separate restricted reader role and return 503 for application writes. Live mode needs an explicit value and the approved live origin. Production cron and provider activation remain separately gated.
- The server-side Vercel OIDC proxy supports both Preview and isolated Production Candidates. The candidate accepts only a pinned candidate backend origin. Vercel's Trusted Sources rules must keep Preview-to-Preview and Production-to-Production permissions separate.
- `server/scripts/atlas-backup.ts` verifies the Atlas URI and source collection inventory, streams ciphertext to the private archive directory, checks integrity and restores only to a fresh loopback MongoDB daemon and alternate namespace. It never starts the legacy application against Atlas.
- Signed-in PostgreSQL customers can save Bengali or English to their account. The frontend scopes the preference cache and queued updates to the active session. Existing public and legacy browsing retains its local preference behavior.

## Resume

Verify the archive restore and run the idempotent conversion against an independently isolated local PostgreSQL rehearsal. Finish the focused regression checks and additive staging schema update. Deploy protected candidates without domain assignment only after the exact database, read-only role, project and cross-project rules pass verification. Restore the separate Chrome review session for six-role staging verification. Publish only the reviewed development branch once the repository webhook check establishes isolation. Use the [Round 9.2B production checklist](../round-09-02b-bepro-preview/production-cutover.md) and the [requirements tracker](../PRIYOPET_IMPLEMENTATION_TRACKER.md) for the remaining owner, acceptance and cutover decisions.
