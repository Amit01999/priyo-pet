# Preview deployment

For the current hosted setup, follow [Round 9.2](../round-09-02-hosted-preview/01-vercel-and-git.md). It records the existing Neon database and the Preview-to-Preview Trusted Sources approach. The original readiness checklist below documents the previous bypass-based proposal.

1. Verify both existing projects point to the same approved feature branch and that their Production branch configurations will be left alone.
2. Choose the existing frontend and backend Preview branch addresses. Use deployment protection for both. Record the exact frontend origin for the backend. Point the frontend rewrite at the matching protected backend deployment.
3. Apply the branch-scoped Preview variables in the [environment checklist](06-environment-variables.md). Use a synthetic Neon branch and matching marker. Use deployment protection bypass on the server-side rewrite. Keep the bypass token solely in the frontend project configuration.
4. Run the dedicated direct migration CLI against confirmed staging. The guarded bootstrap defaults to `npm run pg:release-provision-admin --prefix server -- inspect`. Use a generated staging account email in `example.test` and inject the provisioning variables from the environment checklist. On an approved empty staff installation, run the command with `apply`. The command refuses when a superadmin already exists. Enroll the named operator through the staff login. Use the existing staff directory to create other synthetic staff and the customer registration flow for the synthetic customer. Leave payment, provider delivery and policy gates disabled. Production startup rejects the synthetic account domain.
5. After authorization, deploy the backend Preview first, set the frontend's branch-specific backend origin, and deploy the frontend Preview. Run the actual Preview verification of rewrite, protection, secure cookies, dynamic API files, PDF assets and Neon roles and SSL. A synthetic staging chronology should include manual maintenance invocation, no external transport activity and expiry recovery.

For a reviewed synthetic legacy fixture, inspect it with the established local `pg:rehearse-workspace` command. Prepare the fixture in the ignored `server/postgres.local/synthetic` directory. In the approved staging-only terminal, set the matching backend profile variables and `PRIYOPET_STAGING_FIXTURE_APPROVED_SHA256` to the inspected content digest. Run `npm run pg:rehearse-workspace --prefix server -- import-staging <fixture.json>`. The command requires the staging database marker and fixture-domain identities and reports import outcomes without showing records. Enablement and first import require an authorized staging environment.

```powershell
$headers = @{ Authorization = 'Bearer ' + $env:CRON_SECRET
    'x-vercel-protection-bypass' = $env:PRIYOPET_WEB_API_BYPASS }
Invoke-RestMethod -Method Get -Uri ($env:PRIYOPET_WEB_API_ORIGIN + '/api/internal/maintenance') -Headers $headers
```

Keep synthetic browsing confined to its matching frontend origin. Native Cron Jobs run against the production deployment. Manual Preview invocation exercises the same handler. [Deployment environments](https://vercel.com/docs/deployments/environments) · [Automation protection bypass](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)
