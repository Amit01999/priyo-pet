# Phase 3B.2 · PostgreSQL identity, sessions and MFA

## Scope and architecture

The identity foundation is available through an isolated PostgreSQL adapter and synthetic test harness. The public application still boots with its MongoDB configuration. The existing Express routes, JWT environment, Mongoose models, browser session contexts, private cache and staff portal are unchanged. No hosted access, production migration, dual writes, production MFA enforcement or new staff roles were enabled.

Reviewed the master requirements, tracker, V1/V2 comparison and revised role, privacy and data designs, final readiness, Phase 1/1.1 security, Phase 3B.1 and 3B.1.1 reports and UI.2 handoff. The relevant requirements are PP-02, PP-04, PP-09, PP-42, PP-46 and BASE-01–03. D02, D10 and D22a remain approval gates.

The running MongoDB application has separate Admin and Customer account models and refresh-token collections. Its services use bcryptjs, JWT access tokens with realm, purpose, issuer and audience checks, and opaque refresh cookies scoped by realm and path. The services check live sessions and current account generations. The lifecycle service advances generation to invalidate credentials. React uses separate TanStack Query private scopes, restores sessions and supports deferred logout without clearing a replacement cookie. Reviewed `Admin.model.ts`, `Customer.model.ts`, `RefreshToken.model.ts`, `CustomerRefreshToken.model.ts`, `auth.service.ts`, `customerAuth.service.ts`, `accountLifecycle.service.ts`, `session.service.ts`, both auth controllers and middleware, `sessionRequest.ts`, `src/lib/api/sessionClient.ts`, and the existing auth and account lifecycle tests. There is no public password-reset workflow in the existing authentication routers.

## Data model

The new namespace is `priyopet_identity`. The independent `drizzle-identity` journal and `priyopet_identity_migrations.__drizzle_migrations` preserve the original infrastructure migration and assertions. The dedicated CLI uses the existing checked bootstrap marker, local-only PostgreSQL target and advisory lock. The fixture applies the same SQL in a generated, disposable schema. The migration proof also applies the unmodified versioned SQL and repeats it with the normal migration runner on the isolated test target.

| Table | Keys and integrity | Data and lifecycle |
| --- | --- | --- |
| `accounts` | UUID PK. Unique realm/email and realm/public ID. Partial unique realm/legacy ID. Checks for canonical email, public/legacy ID format, realm/role consistency, locale, nonnegative generation and archived state. | Customer and staff realm discriminator; staff role nullable only for customer. Provisioning supports admin/superadmin. Future roles can be represented and cannot authenticate in this foundation. Original ObjectId is the public ID for imported accounts. Phone is optional and can be shared. Optional locale, address, district, creator, archive, MFA state and attempt window. |
| `password_credentials` | Account UUID PK and FK. Nullable creator FK. bcrypt format/cost check. | Hash only. Password changes are atomic with account generation, revocation and audit. No public password recovery was added. |
| `sessions` | 24-hex PK and account FK. Live-account partial index and expiry index. Digest format, generation and bounded JSON array checks. | Rolling expiry, revocation, generation, factor verification and at most 32 retired refresh digests with original rotation times. Each device receives its own row. |
| `mfa_factors` | UUID PK, account and nullable creator FK. Partial unique current factor per account. State-dependent secret, grant, expiry and accepted-step checks. | Pending, active or revoked. Pending grant is expiring and hashed. Revocation erases encrypted material. Activation consumes the enrollment time step. |
| `mfa_challenges` | Hash PK, account and factor FKs. Account and expiry indexes. | Short-lived opaque login challenge bound to the account, factor and generation. Success consumes it. Lifecycle changes mark open challenges consumed. |
| `mfa_recovery_codes` | UUID PK, factor FK and unique factor/digest pair. | Independently random 256-bit codes. Store only digests. Consuming a code records the timestamp in the same transaction as issuing the session. A retired factor cannot accept prior codes. |
| `security_events` | UUID PK, nullable subject and actor FKs, subject/time index. Actor-kind and event checks, statement trigger denies update, delete and truncate. | Append-only occurrence timestamp. Self, named staff, system and anonymous attribution. No payload or mutable before/after document. |

Mutable records have UTC creation and update timestamps. Lifecycle methods update modification times. Authentication transitions retain history and use revocation or status rather than deletion. A historical record without a creator remains unattributed. Sessions, challenges and code rows inherit their account or factor association. Audit records carry actor kind and optional actor UUID. Referential constraints restrict physical deletion. Future retention jobs and production migration/runtime privilege separation are required. The isolated migration owner can change database objects, so the trigger is only one layer of production audit protection.

```mermaid
erDiagram
    ACCOUNT ||--|| PASSWORD_CREDENTIAL : authenticates_with
    ACCOUNT ||--o{ SESSION : issues
    ACCOUNT ||--o{ MFA_FACTOR : enrolls
    ACCOUNT ||--o{ MFA_CHALLENGE : attempts
    MFA_FACTOR ||--o{ MFA_CHALLENGE : verifies
    MFA_FACTOR ||--o{ MFA_RECOVERY_CODE : owns
    ACCOUNT o|--o{ SECURITY_EVENT : subject
    ACCOUNT o|--o{ SECURITY_EVENT : actor
    ACCOUNT o|--o{ ACCOUNT : creator
    ACCOUNT {
        uuid id PK
        text realm
        text public_id
        text legacy_id
        text staff_role
        text email
        boolean active
        integer generation
        boolean mfa_required
    }
    SESSION {
        text id PK
        uuid account_id FK
        integer generation
        text token_hash
        timestamptz expires_at
        timestamptz revoked_at
    }
    MFA_FACTOR {
        uuid id PK
        uuid account_id FK
        text status
        text sealed_secret
        integer last_step
    }
```

Account UUIDs are internal. Later orders, carts and CRM links should resolve `(realm, publicId)` at the boundary and use the UUID in PostgreSQL foreign keys. CRM clients and campaign guardians remain separate domains. A clinic client can exist without a customer login.

## Repository, transactions and credential handling

- `repository.ts` supplies account lookup/creation, credential, session, factor, challenge, code and audit storage through an explicit transaction interface over the Phase 3B.1 pool. The service owns authorization and lifecycle rules. Browser and public entry points cannot import the test harness.
- `service.ts` validates a password before starting the short account-lock transaction. It rechecks the account and generation before writing a challenge or issuing a session. Creation, initial credential and registration session are atomic. One realm cannot borrow a matching email, public ID or credential from another. Application commands that set account state or revoke all sessions are internal trusted operations. Later endpoint authorizers must resolve the operator before calling them.
- Refresh, individual revocation, deactivation, credential changes and MFA changes take the same account row lock before dependent writes. The service rereads session state under that lock. Verification reads account and session together and checks realm, ownership, epoch, eligibility and expiry. Errors that require durable effects, such as refresh replay and failed factor attempts, commit first and return controlled errors afterward.
- A refresh collision within five seconds of retirement returns 409. A recognized replay afterward revokes that device. Its grace period is measured from its own rotation. An unknown digest cannot revoke a session. A delayed logout with an expected session ID cannot revoke or clear a replacement cookie. Account-wide revocation bumps generation, marks all sessions revoked and consumes current challenges. Reactivation leaves the higher generation intact. A request that completed before a revocation cannot be recalled, and subsequent access is denied.
- New hashes use the current bcryptjs cost 12 and a 72-byte password ceiling to avoid silently truncating new input. Legacy `$2a$`, `$2b$` and `$2y$` format is accepted within the defined cost range 4–16. Out-of-policy formats go to review. Low-cost historical hashes need an approved rehash strategy. Legacy comparison requires no plaintext export. Unknown-account login takes a bcrypt operation, but historical work factors differ and future transport throttling is required.
- Access tokens use the separate issuer `priyopet-postgres-identity`, distinct realm audiences, HS256 and an injected key. Required access purpose, expiry and ID claims are enforced. Normal JWTs and cookies continue to use the existing MongoDB implementation. New credentials must be issued at cutover.

## MFA and security events

The isolated prototype uses [OTPAuth](https://www.npmjs.com/package/otpauth) TOTP with standard authenticator settings, Node’s [authenticated encryption](https://nodejs.org/api/crypto.html) for encrypted factor seeds and separate random recovery credentials. The service verifies enrollment with a short-lived opaque grant and a code, then returns recovery codes once and invalidates the previous sessions. Later password verification for enrolled administrators and superadmins creates only a five-minute challenge. Successful TOTP accepts each time step at most once under the account lock. The prototype checks one step on either side for clock variance. A recovery code can succeed once even with simultaneous challenges. Eight failed factor attempts across an account’s challenges in 15 minutes suspend factor use until that window ends. Generic failures and rate windows are chosen for this proof and need deployment tuning. See [NIST authentication guidance](https://pages.nist.gov/800-63-4/sp800-63b.html).

Reset is an isolated service operation that requires a different, live MFA-authenticated superadmin and the operator’s password. It retires the old factor, invalidates sessions and old challenges, and returns a replacement enrollment grant while preserving the factor requirement. A second reset cannot overwrite an unexpired pending grant. A password alone cannot create a session in that pending state. Phase 4 must approve and implement verified target recovery, secure handoff, lost-grant handling, approval/notification/audit duties and break-glass rules. No MFA UI, external channel, QR enrollment asset or privileged route is exposed by this phase. D22b remains the separate gate for document verification.

The audit allowlist includes account creation/activation/deactivation, successful and failed sign-in, session and account-wide revocation, replay, password change, pending/activated/reset MFA, failed known-factor attempts and one-time recovery use. No names, emails, hashes, factor seed, grant, code, cookie or token appear in event rows. Unknown login records use anonymous attribution. Phase 4 should run the app under a role that cannot own the audit table, disable triggers, read restricted evidence or export raw security data. Establish deletion/retention, security monitoring, rate limits, and privileged operator permissions with D02/D10/D22a.

## Compatibility and cutover

| Contract | Locally checked | Remaining boundary |
| --- | --- | --- |
| Customer registration | Response status/envelope, ObjectId-compatible IDs, customer fields, normalized phone, cookie scope and duplicate email | Production PostgreSQL route remains unmounted. New password length cap is intentional. |
| Customer and staff login | Real Mongo authentication routers and isolated Express DTO adapter. Admin and superadmin map to the original ID and role. | Password-only prototype baseline. Enrolled staff get a new challenge result, to be designed and enforced in Phase 4. |
| Current user | Profile values, stable identifiers, private response cache headers and unauthorized cases | Full customer profile mutation and wider authorization are outside the parity harness. |
| Refresh and logout | Realm cookie metadata, session/header contracts, rotation and protected follow-up. Session and MFA behavior checked in the DB suites. | HTTPS/SameSite deployment, trusted origins, edge rate limiting and real front-end cutover are later evidence. |
| Disabled, invalid and expired | Invalid/disabled credentials, missing or unrecognized access, expired refresh rejection, validation response shape | Exact text can differ by access failure path. Invalid tokens continue to return controlled 401. Existing JWTs and refresh values intentionally cannot cross stores. |

The fixture converter handles synthetic customer, admin and superadmin records with historical IDs, account status and epoch, optional fields and shared phones. It copies supported hashes directly, repeat-maps the same realm and ID, and reports conflicting ID/email or invalid role/hash for review. Missing active status remains disabled until reviewed. Missing timestamps use insertion time; D14 needs explicit historical provenance rules. The converter never merges contacts or rewrites a conflicting account. Source sessions, retired hashes, refresh tokens, keys and MFA enrollment are excluded. Multi-device and invalidated source sessions require fresh login at the authentication cutover. Operationally, freeze identity changes for the final reconciliation, reconcile per realm and duplicate candidates, change issuer/audience/key boundary and invalidate both legacy and selected-target cookies/caches. Validate old tokens fail and reauthentication works on the authoritative side. Rollback should require fresh authentication in the restored realm and account for any interim password or lifecycle changes before reopening writes. Phase 3C owns real data rehearsal and rollback proofs.

## Isolated configuration

- Existing local test configuration only. Use `POSTGRES_TEST_DATABASE_URL=postgresql://<isolated-test-role>:<test-password>@127.0.0.1:<test-port>/priyopet_test` with the Phase 3B.1 bootstrap identity. The dev target uses its separate local marker and credentials. Start/stop only the selected test cluster. The new command is `npm run pg:identity:migrate -- test` after local bootstrap. The foundation command is separate.
- Service construction accepts `accessKey: <independent random key of at least 32 bytes>` and `mfaEncryptionKey: <different random 32-byte key>`. No environment file or live defaults were added. Tests generate ephemeral keys and passwords. Use a managed secret store with key IDs, rotation and access control before deployment. The authenticated encryption prototype supports one injected key; plan versioned keys and resealing/re-enrollment.
- Dependencies are Drizzle ORM 0.45.4, node-postgres 8.23.1, bcryptjs 2.4.3 and jsonwebtoken 9.0.3, plus the new OTPAuth 9.6.0. No third-party delivery or hosted infrastructure was used.

## Files and verification

Files added include `server/src/db/postgres/identity/{schema,tables,repository,service,tokens,legacy,migrate}.ts`, `server/drizzle.identity.config.ts`, `server/drizzle-identity/0000_identity.sql` and its snapshot/journal, `server/tests/postgres/identity.{lifecycle,mfa,concurrency,parity}.test.ts`, `server/tests/postgres/identityFixture.ts` and this report. Files updated include the server package/lock, foundation typecheck inclusion, local PostgreSQL CLI and the implementation tracker. Existing application routes and existing tests stayed in place.

| Verification | Result |
| --- | --- |
| Unchanged MongoDB backend suite | 129 passed |
| Unchanged frontend suite | 40 passed |
| Unchanged PostgreSQL foundation | 37 passed |
| New PostgreSQL identity suite | 31 passed across four files. 14 schema/lifecycle/legacy, 6 HTTP contract comparisons, 7 MFA and 4 independent-connection concurrency cases |
| Total | **237 passed, zero failures** in the final runs across the four suites |
| Schema generation and migration | Drizzle schema generation reported no pending changes. Initial run caught missing namespace creation in generated SQL. The corrected version applied and replayed locally. The original foundation migration passed separately |
| TypeScript and lint | Frontend application and design preview no-emit checks, backend build, foundation/test typecheck and scoped ESLint passed. Added the existing Express request augmentations to the foundation typecheck when the harness began importing actual routers |
| Production builds | Both passed. Frontend emitted the existing Browserslist and large-bundle warnings. Built frontend asset scan found no preview or identity-fixture markers |
| Legacy startup | Real built Express startup, existing public catalogue and protected admin endpoint passed against isolated MongoDB with PostgreSQL configuration absent. Local Chromium rendered the shop and admin login |
| Isolation | The existing application entrypoints do not import the new identity service. The HTTP comparison adapter lives under tests. Chromium reached the existing 404 at the preview URL against the production build and rendered the public homepage. The local PostgreSQL cluster shut down after verification |
| Whitespace and registers | Git whitespace check and new-file checks passed. Tracker IDs match the master 86 PP/AC and 12 BASE IDs, with all 24 parent decisions retained |

The lock-order tests pause after one transaction has acquired the account lock, then observe independent PostgreSQL connections waiting through `pg_blocking_pids`. Both orderings are exercised for refresh versus logout and refresh versus deactivation. Other tests inspect persisted refresh revocation, account generations, single-use recovery, duplicate reset denial, rollback after a simulated write failure, source timestamps, shared contact information and omission of active/revoked source sessions. Local test success does not certify hosted or production behavior.

## Remaining decisions and Phase 3B.3

D02 controls future staff grants, role changes and privileged access. D10 controls privacy, audit and retention. D22a controls final MFA method, operator recovery and the mandatory Phase 4 enforcement of existing and future administrators and superadmins. Early UI approval remains under D11/D12. D22b, clinical approvals, payments and operational MFA release are independently gated.

Phase 3B.3 is technically ready for its separately authorized isolated scope. Use the account identifier mapping and established local database guard. Preserve shop/customer identifiers and product/variant history. Keep business migrations and authorization adapters separate from this identity proof. D08/D14 still gate hosted data, migration, write freeze and cutover.
