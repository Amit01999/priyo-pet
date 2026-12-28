# PriyoPet Round 9.3.3 readiness

## Functional changes

- The API catalogue documents conditionally mounted WhatsApp, SMS, maintenance and delivery routes, including their authentication and actual response formats. Covered billing, returns, private file and governance request schemas are derived from the same validators as their routes.
- The product profitability report groups either by SKU and sales channel or by product and sales channel. The screen, CSV and PDF use the same grouping and filters. Online rows still use verified payments, POS rows use issued invoices, and posted refunds and credits remain separate. Product totals leave COGS and margin unknown when any contributing SKU lacks cost evidence. Product grouping uses the product's stable identifier. The display uses the catalogue name for POS and historical name snapshots for online sales.
- Managers can reconcile commission accruals to invoice number, Dhaka invoice date, service and the stored rate and basis. This breakdown is available in the report, CSV and PDF. The policy for correction postings and payout approval remains separate.
- Client profiles flag shared primary phone numbers and open an exact, paginated match list scoped to existing registry permissions. Matching uses active normalized records and a client ID rather than placing the phone number in the navigation URL. No automatic merge, client reassignment or stricter phone policy was activated.
- Storefront detail now resets selection when navigating between products, ignores disabled and retired options and prompts if a selected option disappears. It distinguishes a missing product from a temporary read error. The gallery wraps on small displays, image and quantity controls have accessible Bengali and English labels, and specifications are translated.

## Windows backup scheduling

The setup uses `server/scripts/windows-neon-backup.ps1` and the existing `pg:neon-backup` command. It preserves the read-only Neon credential, exact release profile and encrypted local archive checks. Independent cloud backup remains deferred.

1. On the approved Windows workstation, create `server/postgres.local/neon-<profile>/backup-task.env` using the existing backup variable names. Set `PRIYOPET_RELEASE_PROFILE` and `PRIYOPET_BACKUP_APPROVED` to the selected profile. Provide `PRIYOPET_NEON_BACKUP_URL`, `PRIYOPET_NEON_BACKUP_HOST`, `PRIYOPET_BACKUP_DIRECTORY`, `PRIYOPET_BACKUP_PG_DUMP`, `PRIYOPET_BACKUP_AGE` and `PRIYOPET_BACKUP_AGE_RECIPIENT`. Use the separate read-only role and protect both the profile directory and file so only the task user, local administrators and SYSTEM have access. Keep the decryption identity out of the scheduled configuration.
2. Inspect the setup with `powershell -NoProfile -File server/scripts/windows-neon-backup.ps1 -Action Describe -Profile staging`. Run it manually with `-Action Run` using the same profile. Confirm the protected `backup-last-run.json` and verified encrypted archive. Register with `-Action Register -Profile staging -At 03:00` only after that run succeeds. Use `-NodePath` to pin the workstation's absolute Node executable path if needed.
3. Run the registered task from Task Scheduler and check `-Action Status -Profile staging`. The daily schedule uses the workstation clock. The backup itself checks archive age by Asia/Dhaka calendar date. The task can catch up at sign-in and uses three retries at 15-minute intervals, a 45-minute execution limit and duplicate-run suppression. Its interactive-user registration requires a signed-in operator. An unattended service identity would require separate credential and workstation approval.
4. A failed run returns a nonzero Task Scheduler result and writes a redacted `backup-last-failure.json`. Inspect that marker and the task history without copying the credential file into logs. Verify an independent monthly restore and the retention policy separately.

Scheduling remains unactivated until a registered execution and its archive are verified.

## Owner administrator handoff

1. Record the real owner's name and verified staff email through the approved operator channel. Obtain the named migration reviewer, owner onboarding operator and an independent MFA recovery approver. The production owner email and private credentials belong in the approved secret handoff, outside this repository.
2. When cutover is separately authorized and source migration evidence is reconciled, review imported active, disabled and archived staff and superadmins against the migration crosswalk. Keep the existing realm and public identifiers, and confirm which authorized superadmin can perform onboarding. A matching customer email never identifies an authorized staff account.
3. An existing authorized superadmin uses the staff workflow to create the named owner account when one is needed. Verify an imported owner identity before reusing it, and use the existing independently approved MFA recovery workflow if its authenticator is unavailable. Keep the first-admin provisioning command for the case where the approved target has no superadmin. Its existing approval, profile and database identity checks remain in force.
4. Have the owner authenticate, enroll their own authenticator, store recovery codes separately and demonstrate successful second-factor login. Review authorized permissions and test recovery through the approved separate role before reassigning or disabling any legacy privilege. Staff retirement and session revocation use the existing guarded lifecycle. The production writer remains fenced until explicit release authorization.

## Remaining launch work

- **Owner decisions.** Approve financial recognition, correction and refund disposition, stock re-entry, commission payout policy, shared family-number exceptions, medical disclosure and retention, document acceptance and reminder escalation. Confirm the named owner identity and cutover operator. Existing review workflows and ledgers remain available under already established gates.
- **Credentials and external configuration.** Provide the two separately scoped private Backblaze application keys, bucket endpoints and CORS policy. Configure approved messaging credentials and recipients for provider acceptance. The Atlas CLI is optional with the verified manual freeze procedure below. Independent backup activation remains deferred.
- **Verification and acceptance.** Verify real staging file storage using synthetic files, register and verify the workstation backup task, rehearse combined database and file recovery, and complete owner acceptance for approved role, bilingual, clinical and accounting workflows. Atlas is still authoritative, and the exception decisions, final import and domain switch require separate authorization.

## Requirement closure

Across the 86 requirement and acceptance IDs, the tracker has 38 implemented and awaiting verification, 17 partial, 14 awaiting verification, six awaiting external configuration, six awaiting owner decisions and five future-scope. This increment preserves 12 baseline protections and 24 owner decision records.

| IDs | Exact open scope |
| --- | --- |
| PP-01, PP-10 | Verify the full P1/P2 role and workflow matrix and resolve any remaining legacy and cross-channel gaps. Owner acceptance remains open. |
| PP-02 | Complete the remaining public, administrative, document and provider translations and obtain bilingual review. |
| PP-12 | Approve source migration exceptions and collect final Atlas control-plane and reconciliation evidence under separate authorization. |
| PP-28, PP-61 | Approve the release or disposal of returned shop stock and remedy historical lot holds with evidence. Connect any newly approved re-entry and correction paths to their original movements and settlements. |
| PP-31, PP-34 | Confirm timing, templates, recipients, provider access and delivery evidence. Complete live provider acceptance and escalation behavior for eligible channels. |
| PP-39, PP-41 | Approve the recognition and adjustment rules, and reconcile remaining cash, online and clinic views against the same owner-approved fixture. |
| PP-45 | Verify the private bucket, expiring grants and file lifecycle in staging, then obtain document and printing acceptance. |
| PP-48 | Verify scheduled execution, independent retention, and recovery of matching database and file versions. |
| PP-49 | Authorize wider medical disclosure and erasure rules before extending the reviewed export scopes. |
| PP-51 | Approve family exceptions and any change from warnings to enforced canonical ownership. The new route only displays exact matches for review. |
| PP-65 | Define commission correction and payout rules and reconcile any eventual settlement to the read-only accrual report. |
| PP-66 | Activate independent monitoring, alert delivery and on-call ownership. Exercise worker recovery with the approved environment. |
| PP-67 | Review remaining hand-authored request contracts and all legacy error and conditional-response variants against callers. Obtain consumer sign-off on the resulting OpenAPI catalogue. |

## Consolidated owner questionnaire

1. Which verified staff email will own production administration, and who independently approves privileged recovery? Identify the authorized reviewer for the imported superadmins before any privilege changes.
2. Who operates the approved Atlas UI freeze and who independently verifies its user inventory? Who reviews the four orphan carts, the unresolved historical stock movement and the unpaired Cloudinary URLs? Keep the existing quarantine and inventory hold until those decisions are recorded.
3. Which return dispositions, inventory re-entry evidence, refund and credit approvals, sales recognition and commission correction and payout rules should finance and inventory operators use? The current reports can be reviewed against a synthetic accounting sample before activation.
4. Which shared-family contact exceptions, medical disclosure and erasure scopes, document limits and reminder escalation policies does the clinic approve? Which operator can approve the corresponding settings?
5. Who owns separate staging and production bucket keys, permitted messaging test recipients, the workstation backup task and recovery verification? Independent backup activation can remain deferred during staging, with the launch risk explicitly tracked.

## One-time MongoDB Atlas migration rehearsal

The existing `server/.env` connection was used for read-only extraction. The archive tool streams BSON directly to age encryption from a primary read. It checks collection inventory and a full content digest before and after export. Strictly matching these checks and a verified restore are necessary because a database-scoped `mongodump` without a writer freeze can see changes during execution. [MongoDB archive behavior](https://www.mongodb.com/docs/database-tools/mongodump/)

The encrypted `atlas-BuhxL2` snapshot restored all 73 documents from 12 collections into a fresh loopback MongoDB. Collection counts, index counts and the full content digest matched. The existing converter used a fresh loopback PostgreSQL database and replayed the same snapshot without duplicate imports. It converted four accounts, 13 products, 14 SKUs, one order and 45 campaign appointments. Order totals and verified payment totals, order-line snapshots, campaign relationships, stock balances, journals and all four password hashes reconciled with zero differences. The converter left four orphan carts in restricted evidence, preserved 14 image URLs with unresolved ownership, and retained one historical order inventory hold. The guarded result is **review required**. MongoDB remains authoritative. The rehearsal issued no production identity, order, notification or inventory writes.

### Manual writer-freeze gate for a later approved window

The extraction connection currently has roles beyond the migration reader role. The Atlas `connectionStatus` command returned role evidence successfully. The migration operator and independent reviewer must complete the following in a separately authorized window. [Atlas database-user management](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)

1. Inventory every route, legacy deployment, worker, scheduler, direct database client and operator with privileges on the source cluster. Record the current Atlas database user roles and scopes and preserve a protected rollback record. The operator needs Atlas UI authority sufficient to inspect and change the scoped database users. The reviewer checks the complete user inventory and confirms that unrelated databases and clusters are outside the change.
2. After explicit freeze approval, stop or drain write entry points and jobs. In the Atlas UI, reduce the existing extraction identity to built-in `read` on `priyopet` while preserving its connection string. Remove all effective write roles from every principal on the selected cluster. Review shared or custom principals rather than guessing how changes would affect other workloads. Confirm old writers are drained and role changes are active before starting the snapshot. This procedure authorizes full continuity of the existing site until the approved window begins.
3. Record the independent UI review in the protected file `server/postgres.local/atlas-round93/manual-writer-review.json`. Include `projectId`, `clusterId`, `clusterName`, `sourceHost`, `database`, `ticket`, distinct `operator` and `reviewer`, `freezeStartedAt` and `checkedAt` in ISO UTC, `uiInventoryComplete`, `trafficAndJobsDrained`, and the complete `users` inventory. Each user contains `username`, `databaseName`, `roles` with `roleName` and `databaseName`, and `scopes` with `type` and `name`. Keep the freeze ticket and start time stable when refreshing the independent check. The review expires after two hours and never includes passwords, URIs or app credentials.
4. From `server`, set `PRIYOPET_ATLAS_FENCE_MODE=manual-ui` and `PRIYOPET_ATLAS_READ_APPROVED=priyopet` and run `npm run atlas:rehearse -- verify-fence`. The approved final archive uses `npm run atlas:rehearse -- final-backup` with `PRIYOPET_ATLAS_FINAL_BACKUP_APPROVED=priyopet`. The tool checks the latest complete inventory for writers and independently verifies that the current extraction account has only the source database's `read` role. It rechecks the freeze and content digest after the final export. The current rehearsal archive lacks the final marker and cannot authorize an import.
5. Require explicit approval bound to the final archive SHA-256 in `PRIYOPET_ATLAS_CUTOVER_APPROVED_SHA256` before running `npm run atlas:rehearse -- restore-and-migrate <final-archive> --apply`. The existing guard verifies the exact Neon project and branch, schema, TLS, migrator, writer fence, nonpopulated target, final digest and archive binding. It rechecks the Atlas freeze and content before and after conversion. Review exceptions and counts before separately approving any live website switch or enabling the Neon application writer.

### Rollback boundary

Before the website switch, retain MongoDB as the system of record. If the window is abandoned, keep the Neon writer disabled and restore the exact original Atlas role assignments and worker configuration from the protected inventory under authorized operator control. Preserve the candidate's migration checkpoint and report. An interrupted conversion resumes only with the same archive and a matching freeze. If the source has changed and a new archive is required, use a separately approved clean Neon destination or recovery procedure. A target populated by another archive rejects rebind. After a live switch accepts new writes, stop both writers and reconcile post-switch changes before routing traffic back to Atlas. The migration does not silently discard them.

## Protected release

The initial Vercel uploads omitted tracked modules from the release snapshots. The alias guard rejected those builds. Full Git exports restored the missing files, all four replacement builds reached READY, and only the existing protected aliases were updated to application commit `81e86bf370527829cc58e65b03cf9ee0bbb2457a`.

| Protected release | Frontend deployment | Backend deployment |
| --- | --- | --- |
| [Staging](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) | `dpl_Fxv8ejTJBUrg1dR6qw7Rq5Ahjfz5` | `dpl_FF1Bc6NfzGySF6bXazfjDdnzyYA3` |
| [Read-only production candidate](https://priyopet-frontend-candidate-bepros-projects.vercel.app/) | `dpl_Aj3Jv319kK3DeLZMXLRVe1c3o7Z8` | `dpl_8RvawoFbshHUFjoaubDqeuuWyqqw` |

The separate authenticated Neon preflight confirmed project `gentle-pond-04205540`, branch `br-dark-sunset-bnlshru0`, schema readiness and disabled application writer login on `priyopet_production`. The public homepage, storefront and legacy API health each returned HTTP 200. GitHub `main` remained at `33bfc62f17ad69dcfafaba272405e27c349d9ff6`.

## Verification results

| Suite or check | Result |
| --- | --- |
| Legacy backend | 129 passed across 20 files. |
| PostgreSQL compatibility and domain regression | 184 passed across 30 files. The initial run passed 175 tests and hit a fixture hook timeout in the HTTP parity file. Its nine tests passed in an isolated rerun with a 60-second setup allowance. Assertions and the repository timeout configuration were preserved. |
| Release and workspace regression | 55 passed across five files. A focused rerun also passed all five Atlas cutover cases. The focused rerun is included in the 55 total. |
| Frontend and proxy | 41 frontend and six proxy tests passed. |
| TypeScript, lint and builds | Frontend, backend and PostgreSQL type checks passed. Frontend and PostgreSQL lint passed, and both local production builds passed. The frontend build reported outdated Browserslist data and large chunks. Four verified Vercel builds reached READY. |
| Hosted staging | 19 checks passed across all six synthetic roles. Checks included the new same-phone directory filter, product totals, invoice commission breakdown and realm isolation. The storefront passed at viewport widths of 390 and 1024 pixels. A separate generated fixture verified that a sold-out option is skipped by default and a disabled option is excluded. The fixture was archived afterward. |
| Read-only candidate | Anonymous frontend and backend requests returned 302, authenticated readiness returned 200 and a write probe returned 503 `RELEASE_READ_ONLY`. |
| Backup scheduler | Windows script parsing, schedule description and the no-connection backup inspection passed. Registered daily execution remains unverified. |

The distinct automated checks total 415 passing tests after the parity rerun. The protected release verification exercised synthetic data. Live B2 uploads, independent recovery, source freeze and the final import remain pending.
