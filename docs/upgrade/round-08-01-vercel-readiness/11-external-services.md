# External services and clinic approvals

| Service | Required inputs and gates |
| --- | --- |
| Vercel | Existing project names, production branches and aliases, separate Preview protection and bypass, confirmed environment scoping, physical function region near Neon and authorized operator. |
| Neon | Separate isolated branches and credentials, selected major, extension support, matching profile marker, tested TLS, runtime limits and independent backup. D08 and D14. |
| Temporary private S3 uploads | Private bucket, matching environment suffix, Block Public Access, TLS and encryption, allow only the exact frontend origin to PUT with the signed checksum, content type and conditional header. Restrict access to `temporary-uploads/`. Set short object expiration for the temporary prefix and retain database backups for permanent bytes. D10. |
| Existing product media | Preserve historical Cloudinary URLs and current operational credentials. Any PostgreSQL Cloudinary write or cleanup provider needs an approved namespace and ownership verification. |
| Meta WhatsApp | `PRIYOPET_PROVIDER_CHANNELS_APPROVED`, `PRIYOPET_PROVIDER_CHANNELS` including `whatsapp`, approved templates and consent, `PRIYOPET_META_PHONE_ID`, `PRIYOPET_META_VERSION`, secret `PRIYOPET_META_TOKEN`, `PRIYOPET_META_EN_LOCALE`, `PRIYOPET_META_BN_LOCALE`. For approved callbacks, also `PRIYOPET_PROVIDER_WEBHOOKS_APPROVED`, secrets `PRIYOPET_META_WEBHOOK_SECRET`, `PRIYOPET_META_VERIFY_TOKEN`. D09 and D15. |
| SMTP | Approved channel `email`, `PRIYOPET_SMTP_HOST`, `PRIYOPET_SMTP_PORT`, `PRIYOPET_SMTP_USER`, secret `PRIYOPET_SMTP_PASSWORD`, `PRIYOPET_SMTP_FROM`, `PRIYOPET_SMTP_SUBJECT`. Verify actual SMTP connectivity and acceptance from the chosen runtime. |
| Bangladesh SMS | Select actual vendor and sender. An approved HTTPS bridge uses `PRIYOPET_SMS_BRIDGE_ORIGIN`, secret `PRIYOPET_SMS_BRIDGE_TOKEN` and `PRIYOPET_SMS_WEBHOOK_SECRET`. Its signed callback and idempotency contract must be verified with the chosen vendor. |
| Dispatch | `PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED=1` separately from channel and webhook enables. `PRIYOPET_PROVIDER_FALLBACK_ORDER` and `PRIYOPET_PROVIDER_CALLBACK_FALLBACK_SECONDS` are optional approved policy. All external transports stay disabled in Preview. |
| Backups and monitoring | Independent encrypted storage and restore runner, log and alarm destinations and on-call owner. No request body, secrets, medical URLs or provider tokens in monitoring. |
| Owner approvals | Role and finance access, clinical regimens and alerts, file retention and signed consent, refund/credit/disposition and commissions, MFA recovery, QR audience, final staff trial and migration sign-off. [Owner register](../phase-03a-v2/09-owner-decisions.md) |
