# PriyoPet Round 9.3.3 readiness

## Functional changes under verification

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
- **Credentials and external configuration.** Provide the two separately scoped private Backblaze application keys, bucket endpoints and CORS policy. Provide project-read Atlas CLI access to verify the agreed source and configure approved messaging credentials and recipients only for authorized provider acceptance. Independent backup activation remains deferred.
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
