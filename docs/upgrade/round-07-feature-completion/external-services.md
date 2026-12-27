# External services and credentials

Local demonstration uses synthetic accounts, local PostgreSQL and the existing isolated provider switches. Supply real credentials through the selected secret store during authorized onboarding, with separate staging and production identities.

| Service | Accounts and configuration required | Gate and local state |
| --- | --- | --- |
| Official WhatsApp Cloud API | Clinic-owned Meta Business account, business verification, dedicated number, phone/business IDs, approved template IDs by language, scoped access token, application secret and webhook verification token. | D09. Adapter, webhook validation and queue reconciliation exist. Activation and provider delivery evidence are pending. |
| Email | Clinic-approved sender domain and DNS validation, TLS SMTP or transactional provider, scoped credentials, sender identity and receipt/failure monitoring. | D09/D11. Existing mail integration and queued documents are present. No dispatch exercised in Round 7. |
| SMS | Approved local vendor, sandbox endpoint/account, scoped API token, sender name, delivery/STOP webhook secret and test-recipient allowlist. | D09. The local gateway contract exists. A vendor and sandbox authorization are pending. |
| Private object storage | Private S3-compatible bucket or equivalent approved endpoint, least-privilege service identity, keys, region, lifecycle and recovery policy. | D08/D10. Isolated private files and grant flow work without a public bucket. Hosted file storage and restore consistency require verification. |
| Backup destination | Independent offsite storage, backup/restore role credentials, encryption, 30-day retention and monthly restore operator/schedule. | D08/D10/D14. Local archive tooling exists. Offsite policy and a repeatable independent restore gate are pending. |
| Hosting and data migration | Dedicated environment URLs, PostgreSQL roles, origin/TLS configuration, database and assets snapshots, maintenance window and approved rollback access. | D08/D14. Production remains on MongoDB until explicit cutover approval. |
| Monitoring | Clinic-owned error tracking/alerts, environment-specific credentials, alarm recipients, redaction rules, alert duty and retention. | D10/D23. Operational health and structured logs exist. Hosted alerting, incident routing and retention verification are pending. |
| Existing catalogue assets | Approved rights-cleared product images; Cloudinary access and account ownership only if owner authorizes hosted asset work. | D23. Existing local imagery and legacy references remain available for review. Round 7 used a synthetic private test image only. |
| Payment | Approved manual bKash merchant details and documented verification responsibility for existing operations. | D07. Payment gateways are future scope. Local verification exercises read/draft paths and synthetic historical records. |
| Privileged sign-in | Named administrators, protected MFA factors, independently approved recovery procedure, staff cutover and hosted HTTPS. | D02/D22a. Existing MFA infrastructure available. Deployment enforcement and recovery approval are pending. |
