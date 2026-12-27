# Phase 1 — Authentication, sessions, and private data isolation

Implementation baseline was PriyoPet repository HEAD `33bfc62`. The existing audit at `PRIYOPET_PROJECT_AUDIT.md` was preserved. Testing used generated accounts and products, a temporary loopback MongoDB instance, and test-mode notification providers.

## Confirmed issues and root causes

| Audit finding | Confirmed behavior before the change |
| --- | --- |
| A1 | The admin access verifier shared the signing secret with customer access and accepted a signature without checking a token domain or staff identity. Protected requests did not check a live staff role, account or session. |
| A2 | The campaign router resolved the URL slug. Record-level appointment data access still filtered by appointment ID alone. This affected detail, notes, status, payment actions, ticket PDF and deletion. |
| A10 | One React Query client stored account and admin data under unscoped keys. Auth transitions did not clear those entries or fence old responses. Checkout and cancellation invalidated an incomplete set of cached views. Several customer views misrepresented failed reads as loading, empty data, or success. |
| A14, auth and session portions | Access tokens survived server logout until JWT expiry. Refresh did a read/revoke/insert sequence so concurrent calls could race, including at browser startup. Login and refresh checked activation, while many bearer-protected routes did not. Profile updates filtered by ID alone. |

## Authentication architecture after Phase 1

1. The application still uses the existing Express routes and separate admin and customer auth stores. Login checks the password and active account in the corresponding collection. Customer registration retains its existing fields, password handling and automatic sign-in. Both existing staff roles retain the same access to the current staff routes.
2. The server issues an HS256 access JWT with explicit issuer, identity-specific audience, identity, access purpose, subject, expiration and session ID. On protected requests, the server verifies that contract and reads the associated live session and active account. For staff, the role comes from the current Admin record and must be either `admin` or `superadmin`. Customer profile writes also require an active customer in the write predicate.
3. Refresh cookies remain HTTP-only, same-site lax, path-scoped and secure in production. A versioned session document in the appropriate existing refresh collection has one active opaque credential hash at a time. Credential rotation compares the current hash, expiry and revocation state in one conditional database write and retains the stable session ID. A competing retry receives `409 REFRESH_CONFLICT` during the short race window. A known superseded credential used after that window revokes the affected session. Expired, revoked, wrong-domain and mismatched-session credentials are rejected. The stored expiry advances on successful refresh and existing TTL indexes clean expired rows.
4. Logout revokes the matching session identified by the refresh cookie or a valid access JWT, so its outstanding access tokens lose authorization on subsequent requests. Logout clears the cookie with matching attributes. Refresh failure leaves cookies alone to avoid a late response overwriting or clearing a newer cookie. Successful sign-in replaces the cookie and revokes the previous same-domain browser session. Auth and protected responses use `Cache-Control: private, no-store`.
5. The frontend has dedicated admin and customer clients and a credential-free public client. Each private client coalesces refreshes, uses Web Locks for same-origin cookie operations when available, and coordinates logout and login replacement across tabs with BroadcastChannel. A protected 401 triggers one refresh-and-retry flow for the original session. Terminal unauthorized responses clear local identity. Failed network logout immediately clears local state and records a local retry marker for a later page load.

### Campaign and browser data isolation

- Campaign appointment detail, notes, status, payment actions, PDF and deletion use the resolved campaign ID plus the appointment ID for lookups and mutations. Cross-campaign, malformed or missing record IDs return 404. Legitimate same-campaign actions retain their existing state transitions and PDF generation.
- Private query and mutation keys include domain, account ID and browser session generation. On an identity change or logout, the client cancels and removes the previous private queries and removes the corresponding mutation-cache records. It aborts old transport activity and rejects late responses before they can be returned to callers. Protected route content remounts at the new session generation. Public catalog and campaign caches survive a private session change.
- Checkout invalidates the cart and order history, including the overview. Cancellation invalidates order lists and the affected detail. Profile changes update the identity store used by the profile and shipping defaults. Customer cart, order list, overview, order detail and confirmation handle failed reads instead of reporting success or waiting indefinitely.

## API, configuration, and deployment

| Area | Implication |
| --- | --- |
| Routes and response shapes | Existing API paths and auth response fields remain. Login, registration and refresh add `data.sessionId`. Refresh and logout accept an optional `sessionId` body field to bind browser operations to the expected session. Anonymous, expired, revoked and wrong-domain access returns 401. A cross-campaign appointment ID returns 404 under the selected campaign path. |
| Environment | No new required environment variable, library dependency, collection or migration. Existing JWT, cookie, allowed frontend origin and lifetime settings still apply. Refresh schemas gain version, previous-hash history and rotation timestamp fields. |
| Session cutover | **All pre-Phase 1 admin and customer sessions require sign-in again.** Old JWTs lack the required claims and old refresh documents do not have the new credential format/version. Existing refresh records age out under their existing TTL. Account credentials stay valid. |
| Rollout | Release the API and SPA together. Confirm the deployed frontend origin, cookie domain, HTTPS and same-site behavior with staging accounts. Users with a cached older SPA may need to reload before signing in. A rollback to the prior API would restore the old authorization boundary. |

## Files changed

| Area | Paths |
| --- | --- |
| Server identity and session | `server/src/services/{auth,customerAuth,session}.service.ts`, `server/src/controllers/{auth,customerAuth}.controller.ts`, `server/src/middlewares/{requireAuth,requireCustomerAuth}.ts`, `server/src/models/{RefreshToken,CustomerRefreshToken}.model.ts`, `server/src/routes/{admin,customer}/auth.routes.ts`, `server/src/utils/sessionRequest.ts`, `server/src/config/constants.ts`. |
| Campaign isolation | `server/src/controllers/adminAppointment.controller.ts`, `server/src/services/{appointment,payment}.service.ts`. |
| Browser session and routing | `src/App.tsx`, `src/components/auth/{RequireAdminAuth,RequireCustomerAuth}.tsx`, `src/contexts/{AdminAuthContext,CustomerAuthContext,AdminCampaignContext}.tsx`, `src/lib/privateQueries.ts`, `src/lib/api/{client,customerClient,sessionClient,publicClient,adminAuth.api,customerAuth.api,publicCampaign.api,shop.api}.ts`. The shared session client replaces `src/lib/api/{authToken,customerAuthToken}.ts`. |
| Scoped frontend consumers | `src/components/Header.tsx`, `src/components/shop/{CartContent,ProductCard}.tsx`, `src/components/admin/{AppointmentDetailDialog,ProductFormDialog,ShopOrderDetailDialog}.tsx`, `src/pages/account/{AccountOrderDetail,AccountOrders,AccountOverview}.tsx`, `src/pages/shop/{Checkout,OrderConfirmation,ProductDetail}.tsx`, `src/pages/admin/{AdminAppointments,AdminCategories,AdminCustomers,AdminDashboard,AdminProducts,AdminShopDashboard,AdminShopOrders,AdminShopSettings,AdminSlots}.tsx`. |
| Automated verification | `server/tests/integration/{phase1.authorization,phase1.campaignIsolation,auth.flow,appointment.duplicate,appointment.payment}.test.ts`, `server/tests/frontend/session.test.ts`, `server/tests/helpers/factories.ts`, `server/tests/setup.ts`, `server/{vitest.config.ts,vitest.frontend.config.ts,package.json}`. |
| Report | `docs/upgrade/phase-01-auth-security.md`. |

## Verification record

| Check | Result |
| --- | --- |
| Backend Vitest and Supertest | **PASS** — 55 tests across 14 files. The initial test database failed to start with MongoDB 7 and the harness's old default storage engine. The completed run used the cached local MongoDB 7.0.24 binary with WiredTiger and fresh, temporary databases. |
| Backend regression coverage | Staff operations with both roles, customer operations, access-token separation, inactive accounts, expiry, refresh contention, replay, logout revocation, cross-campaign operations and same-campaign success, and cart/order ownership. Existing public campaign, payment, booking and upload tests passed. |
| Frontend Vitest | **PASS** — 5 tests via `npm --prefix server run test:frontend` (equivalent direct Vitest invocation). Covers delayed private responses through account switch, scoped cache eviction, public/admin cache preservation, refresh coalescing and retry, logout during restoration, terminal unauthorized handling and the credential-free public client. |
| TypeScript | **PASS** — no-emit checks for the frontend app, Vite configuration and backend. |
| Production build | **PASS** — frontend `npm run build` and backend TypeScript production emit (`tsc -p server/tsconfig.json`). The frontend build reports stale Browserslist data and a chunk-size warning. |
| Local browser | **PASS** — Headless Chromium exercised the corrected production frontend and compiled Express API against an isolated MongoDB. Verified homepage, storefront listing and product detail, campaign page, protected-route redirect, customer login, cross-tab cookie refresh and logout, same-browser account switching, reload, staff login, campaign selector fetch and shop dashboard. Customer A's cart remained absent after switching to Customer B. External browser requests were blocked. Browser verification caught an admin campaign provider hook placement error, which was corrected before the passing rerun. |
| ESLint on changed frontend files | **PASS** — zero errors and three existing Fast Refresh export warnings in context modules. |
| Hosted environment | **UNVERIFIED** — deployed cookie/site topology, load balancer behavior and production databases were outside this local verification. |

## Remaining limitations and follow-up

- Live admin and customer account checks and session reads add database work per private request. Measure latency and 401/409 rates in staging at representative concurrency.
- Browser locks and tab messaging are origin-local and browser-dependent. The fallback can require signing in again after a lost or delayed refresh response. The session retains the latest 32 superseded credential hashes for replay recognition and logout races. Older credentials are rejected without a replay-attributed revocation.
- Logout during a network outage clears browser state immediately. Phase 1.1 adds account-wide invalidation and defines how the browser retries a failed logout safely.
- The shop uses refetching for changes made by another user or in another browser. There is no live push channel for order or inventory updates.
- Run the staging sign-in, cross-role, logout and same-site cookie checks before rollout. Preserve the session-bound authorization check when adding any future staff permissions. Assess the other audit findings separately from this phase.

## Phase 1.1 — Account lifecycle and offline logout

### Confirmed gaps

An active-account check denied access while an account was disabled. It left the existing refresh session and access credentials eligible for use if the same account was re-enabled. Source inspection found no admin, superadmin or customer activation or deactivation API. The staff seed creates a missing admin, customer registration creates a new active account, and the customer profile update cannot change activation status.

The browser cleared private state immediately during logout. A logout started before the browser knew the session ID could still record an unbound retry. On a later page load, that retry could act on a newer account's cookie. A delayed cookie-clearing response also needed to be avoided for retries bound to a known session.

### Implementation and future callers

- `setAccountActive(identity, accountId, isActive)` in `server/src/services/accountLifecycle.service.ts` is the internal lifecycle entry point. Use `admin` for both staff roles and `customer` for a customer. Disabling sets `isActive: false` and increments the account's session generation in the same MongoDB document update. Reactivation sets `isActive: true` and retains that generation. The return value tells the caller whether the account was found.
- `invalidateAccountSessions(identity, accountId)` advances the same generation without changing activation. Future authorized staff, role, or credential-management operations can use it when all devices must sign in again. The caller owns authorization. If a future policy requires the account edit and session invalidation to take effect together, extend the service to apply both fields in one account update. Administrative scripts and future endpoints must use this lifecycle service, or enforce the same atomic update for a disable operation.
- Sign-in records the current account generation on the new refresh session. Access and refresh require the session generation to match the active account. The refresh handler checks invalidation before classifying a retry as a rotation conflict and checks the account again after the rotation write. A concurrent refresh or a sign-in started from an earlier account snapshot cannot produce usable credentials for the new generation. Only a new sign-in under the current generation establishes a usable session. Invalidated session rows age out through the existing TTL.
- Browser logout still clears private state synchronously. A retry can target only the recorded session ID and sends `preserveCookie: true` on the existing logout route. That option requires a session ID and prevents a delayed retry response from clearing a newer shared cookie. A marker recorded before the session ID was known blocks local restoration until explicit sign-in. It never issues an unbound retry.

### Phase 1.1 files

| Area | Paths |
| --- | --- |
| Account and session lifecycle | `server/src/services/{accountLifecycle,session,auth,customerAuth}.service.ts`, `server/src/models/{Admin,Customer,RefreshToken,CustomerRefreshToken}.model.ts` |
| Logout retry | `server/src/controllers/{auth,customerAuth}.controller.ts`, `server/src/utils/sessionRequest.ts`, `src/lib/api/sessionClient.ts` |
| Regression coverage and report | `server/tests/integration/phase1.accountLifecycle.test.ts`, `server/tests/frontend/session.test.ts`, `docs/upgrade/phase-01-auth-security.md` |

### Phase 1.1 verification

| Check | Final result |
| --- | --- |
| Backend Vitest and Supertest | **PASS** — 61 passed, 0 failed across 15 files. The six new cases cover both staff roles, multiple devices, customer reactivation, fresh sign-in, unchanged sessions for unrelated users, generation-zero compatibility, a controlled refresh/deactivation race, and bound logout retries. |
| Frontend Vitest | **PASS** — 7 passed, 0 failed. Two new cases cover immediate cache clearing after a failed-network logout, subsequent account switching, and blocking unbound logout retries across reload. |
| TypeScript | **PASS** — frontend app, Vite configuration, and backend no-emit checks. |
| Production builds | **PASS** — frontend `npm run build` and backend production TypeScript emit. The frontend retains the existing Browserslist and chunk-size warnings. |
| Local checks | **PASS** — ESLint on the changed browser session client and `git diff --check`. |

The initial backend run caught a stale-token retry returning 409 after a disable-and-re-enable cycle and encountered a temporary MongoDB startup timeout in the upload test file. The invalidation check now takes precedence over the retry response. The final full backend rerun passed, including the upload tests. Total for the final backend and frontend suites was **68 passed, 0 failed**.

### Deployment and limitations

Existing Phase 1 accounts and sessions that lack generation fields are interpreted as generation zero. The database does not record earlier disable-and-re-enable cycles. Phase 1.1 requires no migration, new environment variable, new dependency, or blanket sign-out. Roll out the API and frontend together. Use the lifecycle service only once all API instances enforce the generation check. An older API would ignore that check.

Direct database edits that toggle `isActive` without advancing the generation bypass lifecycle invalidation. A request already authorized before deactivation can finish. During an outage, server-side logout still depends on delivery of a retry and possession of a usable credential for the targeted session. If no session ID was captured, local sign-out takes effect immediately and the next explicit sign-in replaces the previous browser session. Continuity of a pending logout across reloads depends on browser session storage. Hosted environments and production data were outside verification.
