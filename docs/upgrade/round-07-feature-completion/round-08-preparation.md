# Round 8 comprehensive testing preparation

Round 8 can start comprehensive isolated verification for implemented workflows. Outstanding implementation work and policy approvals remain separate prerequisites for whole-platform acceptance.

1. Freeze the local fixture baseline. Run the complete existing backend, PostgreSQL, frontend, TypeScript and build suites. Rehearse migrations, backup and rollback on the dedicated test database. Record new test totals.
2. Exercise all six roles in independent browser sessions. Cover authentication, privileged MFA, recovery, deactivation, account switching, resource ownership, cross-role denials and private file grant expiry/replay.
3. Walk through registration, photo and alert, scheduling contention, attendance, diagnosis, prescription, consent, attachments, vaccination/deworming and checkup. Verify immutable versions and assigned-care permissions.
4. Use approved test policies for FEFO, mixed invoice, partial payment, supplier receipts, refunds, stock disposition and cash close. Test public shop checkout, order verification and returns under concurrent requests and replay. Compare final inventory and money with fixture expectations. Include linked deductions with exact, absent and partial lot allocation evidence and pre-link sales. Check that the review never changes stock.
5. Exercise approved provider adapters with synthetic recipients, templates and callbacks. Cover no opt-in, STOP, changed contact, superseded reminders, timeout, retries, delivery ambiguity and channel fallback.
6. Reconcile financial exports and commission to signed examples, measure cross-user freshness and verify Bengali/English coverage on desktop, tablet and mobile and in A4/80 mm output.
7. Verify the agreed AC-01/02 targets under an approved workload. Complete independently authorized staging, staff training, the V1 two-week trial, private backup consistency and an actual restore drill. Obtain separate owner approval for formal release and production migration.

[Remaining application work](remaining-work.md) · [Owner questions](owner-questionnaire.md) · [External setup](external-services.md)
