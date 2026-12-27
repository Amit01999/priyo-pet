# Authentication and session parity

| Area | Operational MongoDB | Isolated PostgreSQL |
| --- | --- | --- |
| Principal | Separate Admin and Customer records and token realms | Account with explicit realm, role and preserved public ID. PostgreSQL UUID remains internal |
| Bearer credential | Existing application issuer and signing configuration | Separate issuer, audiences and signing material. Reject cross-realm and cross-engine credentials |
| Account lifecycle | Active state and generation checked on protected access | Active state and generation checked for access and refresh. Disable and credential-change operations invalidate pre-existing sessions |
| Refresh | Realm cookie, rotating proof and optional expected session public ID | Same transport. Conditional rotation under repository locks. Concurrent rotation reports refresh conflict without invalidating the successful response |
| Logout | Individual revocation. Deferred retry supplies the intended session and may preserve the current browser cookie | Same request contract. A stale retry cannot revoke a replacement session. Refresh/access operations require an active, current session |
| Profiles | Visible account IDs and profile fields | Realm is enforced by the repository. Responses contain public account fields only |
| Storage | Existing bcrypt password records | Supported legacy bcrypt hashes are preserved on import. Unsupported variants and over-limit inputs are identified for controlled remediation. New hashes enforce the bcrypt byte boundary |

`/api/admin/auth` uses `refreshToken`. `/api/customer/auth` uses `customerRefreshToken`. Both use matching cookie paths on set and clear, HttpOnly, SameSite=Lax and configurable expiry, with Secure under production configuration. Login, refresh and logout return private, non-cacheable responses in the isolated adapter. A login replaces its previous realm cookie session. Response JSON carries an access token and public session ID for a successful session, while the refresh proof remains in the cookie.

Local transport evidence is in `tests/postgres/phase6a.http.test.ts` and `identity.parity.test.ts`. Account invalidation, reactivation, existing multi-device sessions, refresh races and rejected credentials are exercised by `identity.lifecycle.test.ts` and `identity.concurrency.test.ts`. The existing React session tests exercise deferred logout and account switching. Issuer cutover, HTTPS cookies through the real reverse proxy, CORS credentials and rolling-deployment cache behavior require 3B.6B/C and authorized staging.

## MFA and cutover

The isolated staff response may report a challenge before issuing any access token or refresh cookie. `identity.mfa.test.ts` and `identity.parity.test.ts` cover challenge, enrollment and recovery behavior. The public customer login has no staff MFA challenge. D02/D22a govern workflow, recovery and controls. Phase 4 must enforce mandatory MFA for administrator and superadmin before the relevant release.

Require fresh authentication when changing the authoritative identity store. Exercise realm-specific cookie clearing, revocation of prior sessions, offline logout and browser cache reset for both forward and reverse cutover. Keep an explicit runbook for unsupported historic hashes, operator recovery and production origin, cookie and rate-limit policy under D08/D10/D14. The Phase 6A HTTP harness preserves path and local flags with synthetic credentials. Production limiter and proxy integration are separate deployment gates.
