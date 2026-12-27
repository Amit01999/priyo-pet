# Phase 3B.6B readiness

The local comparison harness and compatibility changes support a separately authorized 3B.6B integration stage. Continue using generated fixtures and retain the operational MongoDB path as the user-facing authority. Treat the matrices as a list of fixture coverage and unresolved integration requirements.

| Gate | Required evidence | Stage |
| --- | --- | --- |
| Isolated routing | An explicit allowlist, startup guards, independent readiness, predictable error semantics, rollback to an off/safe default | 3B.6B |
| React contract adaptation | Authentication realm and cache resets, form and DTO compatibility, additive/cart flags, unquoted and stale quote behavior, payment and cancellation dialogs, safe checkout-held admin display | 3B.6B |
| Replay and asset UX | Optional campaign key lifecycle and conflict handling, persistence boundaries, image revision conflict/reload, pending cleanup states, staff ownership and provider approvals | 3B.6B/C, D08/D10/D14 |
| Certification | Full isolated browser matrix, state and counts, download transport, hosted behavior only with permitted staging, V2 API specification, interoperability/rollback evidence | 3B.6C |
| Reconciliation | Exact historical inventory/payment/checkout/asset disposition with read-only source and documented exceptions | 3C, D07/D08/D10/D14 |
| Identity release | Fresh login at cutover, secret/issuer separation, production proxy and secure cookie controls, rate limits, recovery and mandatory admin MFA | 3B.6C/4/release, D02/D08/D22a |

Release-critical integration risks are the React assumption of a published order shape for recovery rows, operational secure-cookie and route middleware parity, and outstanding migration dispositions for held data or interrupted provider cleanup. None authorizes altering inventory or enabling public booking. Quote enforcement, clinical QR and migration remain separate decisions. See [the original backlog and evidence](../phase-03b-06-parity-backlog.md).
