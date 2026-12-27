# Campaigns, transport and assets

## Campaigns

- Operational staff discovery lists active campaigns. Public detail and slots require a configured active campaign. Existing public booking UI remains disabled.
- The isolated legacy-path config route accepts only `maxSlotsPerDay`, `slotDurationMinutes`, `registrationOpensAt` and `registrationClosesAt`. Availability, closure and block/unblock use the schedule service. SQL scheduling revisions, fee snapshots and per-day capacity remain available to the domain.
- The admin list, notes, payment decision, delete and ticket calls are bound to the URL campaign before record disclosure. New SQL deletion archives with immutable evidence. Legacy behavior deletes the live record. D10/D14 govern historical retention and migration exceptions.
- Public and staff submission support an optional isolated `Idempotency-Key` header. Public keys are scoped by campaign and channel. Staff keys also bind the actor. An identical accepted request reproduces its original receipt. Different details under the same scoped key conflict. No-header callers keep legacy conflict behavior. SQL retains one write and one attributable event on replay. The current React browser sends no header. 3B.6B owns reload persistence and UI certification.
- CSV and Excel routes use the same validated filters and column normalizers as their list and export services. Files retain Dhaka date semantics, UTF-8 BOM for CSV, XLSX workbook content type and attachment filenames. Formula-like text is protected by the shared formatter. The ticket PDF enforces payment eligibility and staff/campaign scoping. Public document verification remains subject to D22b.

### Future replay client contract

For 3B.6B, generate 32 bytes of randomness and encode the token as a 43-character base64url string. Persist the token before submission in a browser session scope keyed by campaign, public or staff action, and signed-in actor where applicable. Persist only the minimum recovery pointer and keep guardian and payment details out of durable browser storage. Reuse the same pointer for an unchanged retry after a network timeout or reload. When a receipt arrives, show the recovered result and clear the pending pointer. For changed details, surface the conflict and require a deliberate new attempt. Clear private staff pointers on logout. The current operation ledger has no time-based replay expiry. Any expiry must preserve existing committed booking evidence and align with D02/D10/D14.

## Product assets

The isolated multipart handler uses the existing `image` field and upload limits/types. Staff authentication runs before accepting the file. A fixture provider proves the completed upload to the asset service using a server-held proof and the actor. The legacy response exposes only `url` and `publicId`. SQL resolves cleanup requests by provider, public ID, purpose and actor. It never takes ownership from client-provided metadata.

Deletion runs through the existing reference fence and eligibility checks. A linked or historically referenced asset is preserved. Confirmed removal can finish the action. A failed or uncertain provider result stays recoverable with a controlled HTTP response. Presence reconciliation is required where an external side effect may have happened. Image list changes require a current catalogue revision. Public product images, private pet photos and future medical files use separate purposes, permission and policy gates.

`campaign5.assets` covers shared/historic aliases, failure, ownership and metadata separation. `campaign5.parity` and `phase6a.http` add transport evidence. Cloudinary certification requires D08/D10/D11 authorization, a non-production provider account and allowlisted fixture folder, scoped service credentials, verified returned public ID and delivery URL, tests for aliases and ownership, and a rehearsal for timeout-after-delete using provider presence. Assert that shared or historical references preserve the asset and that uncertain results remain recoverable. Keep private-purpose assets under their separate policy and sandbox.
