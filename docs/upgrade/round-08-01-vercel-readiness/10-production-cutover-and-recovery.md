# Production cutover and recovery

Require signed acceptance, confirmed Vercel project branches, clean final Atlas backup, independent archive restore, validated Neon and storage/worker protections, and explicit write-freeze and cutover authorization. Reconcile source counts, stable IDs, payment totals, stock, slots, documents, outstanding evidence and imports. Hold ambiguous records for owner-approved review. Never queue real notifications from synthetic or pre-cutover data.

Use fresh customer and staff sessions after cutover. Preserve compatible password hashes and stable public IDs. Plan for existing users to sign in again and privileged staff to complete MFA before opening the staff workspace.

**Application rollback.** An older code deployment can target the same PostgreSQL system only when a compatibility review proves it supports the current schemas and guarantees. Keep ownership of post-cutover writes on PostgreSQL while reviewing evidence. An older Vercel frontend alone cannot safely change database authority.

**Database failback.** Freeze both write paths, preserve fresh archives, inspect the post-cutover delta, and route each reviewed change through an approved idempotent map. Check independent totals and authorization again. Preserve unmapped visits, prescriptions, private uploads, cash movements, refunds, credits, shared inventory, consent and audit records on PostgreSQL. MongoDB cannot represent all these records. Forward fix or keep a review-only PostgreSQL archive until the clinic approves an explicit reconciliation. The tooling refuses blind rollback after divergence.

**Final release.** Verify health, login, enrollment, revocation, financial boundaries, public routes, authorized document access and outbox status. Confirm monitoring operators, backup restoration and an emergency stop for billing, providers and booking. The production switch and automated deploy require separate authorization.
