# Phase 3B.3 · PostgreSQL customer, catalogue and cart

## Scope and source behavior

The PostgreSQL adapters implement the current commerce model in isolation. The operational Express application still uses its existing MongoDB store, routes and React clients. PostgreSQL is opt-in through the guarded local tool and tests. The implementation uses the existing Phase 3B.2 account UUID, customer realm and public ObjectId-compatible ID. No production migration or dual writes were required.

The review used the V1/V2 comparison and master/implementation registers, the revised data, inventory, finance and migration designs, the final readiness report, the 2A/2B/2C reports and audit closure matrix, 3B.1/3B.2 foundation and staff UI handoff. The shop-relevant actions were checked against `Product.model.ts`, `Category.model.ts`, `Cart.model.ts`, `ShopSettings.model.ts`, `Customer.model.ts`, `product.service.ts`, `productImages.service.ts`, `cart.service.ts`, `customerAdmin.service.ts`, `checkout.service.ts`, the public/staff/customer controllers and the Phase 2 regression suites. The owner requirements and remaining decisions retain their original status.

| Existing behavior | PostgreSQL interpretation |
| --- | --- |
| Customer profile, phone, district and address live on the login account. Staff sees paged directory entries and order history. | Reuse identity columns as the only profile source. Allow shared phone and scope reads/writes to active customer accounts. Use a staff-scoped directory, with inactive state available to authorized staff. Phase 3B.2 registration still creates the account. Order statistics come from an explicitly supplied read contract. Without it the result says unavailable. |
| Categories have canonical slugs. Archive frees the slug and preserves the product link. | Partial unique index over live slugs, including inactive records. Archived rows retain their recorded name and slug and are excluded from operational catalogue queries. Preserve archived slug sentinel values if already present in source data. |
| Simple products have no selectable variant. Variable products price and stock their own variant. Archived/retired records are referenced by history and recovery. | A private base SKU represents a simple product. Each real variant has a stable public ID and a SKU UUID. Products and SKUs are retained when hidden/retired, including after changes in variant mode. The selected mode determines eligibility. |
| The checkout selling price is `priceDiscounted`, even when it is zero or greater than `priceRegular`. The storefront shows a markdown only when regular exceeds selling. | Preserve those semantics. Use exact minor-unit amounts, rejecting malformed, negative, over-precision or over-range amounts. Do not infer a promotion or tax. |
| Cart adds merge quantities for one SKU. Quantity replacement invalidates the old line identity. Availability is recalculated from current data. Normal cart writes make no reservation. | Lock the customer account before cart writes. Additions preserve the line ID, quantity replacement issues a fresh one, and distinct variants stay separate. A line with an unavailable selection remains visible. Quantity edits retain the legacy behavior of showing an unavailable state if a requested quantity exceeds current stock. |
| Public browsing excludes disabled/archived products and inactive/archived parent categories. Staff can manage disabled products and inactive categories. Existing cart eligibility is product/SKU based. | Match listing/detail visibility, including uncategorized products. Allow staff queries of inactive/disabled rows within the live management scope. Preserve existing cart lookup behavior if a category is hidden while the product and SKU are still active. Future policy for category hiding versus direct purchase remains an explicit contract decision. |

## Schema and API architecture

The `priyopet_commerce` namespace contains eight tables. `priyopet_identity.accounts` owns name, email, phone, shipping and locale data. It remains separate from later CRM client, pet and campaign snapshot entities. Staff and customer public IDs or emails may overlap. A cart must reference a customer UUID through the composite identity FK, including when a caller bypasses the TypeScript service.

```mermaid
erDiagram
    ACCOUNT ||--o| CART : customer_only
    CATEGORY o|--o{ PRODUCT : classifies
    PRODUCT ||--o{ SKU : has
    PRODUCT ||--o{ PRODUCT_IMAGE : presents
    SKU ||--|| STOCK_BALANCE : counts
    CART ||--o{ CART_LINE : contains
    SKU ||--o{ CART_LINE : referenced_by
    PRODUCT ||--o{ CART_LINE : must_match_sku
    SHOP_SETTINGS {
        integer slot PK
        bigint delivery_minor
        bigint revision
    }
    CART {
        uuid id PK
        uuid account_id FK
        text public_id
        text legacy_id
        bigint revision
    }
    SKU {
        uuid id PK
        uuid product_id FK
        text variant_id
        text legacy_variant_id
        bigint regular_minor
        bigint selling_minor
    }
```

| Table | Key, constraints and indexes |
| --- | --- |
| `categories` | UUID PK, unique 24-hex public ID with same-format optional legacy mapping, partial live slug uniqueness, name search index. Archive retains the row. |
| `products` | UUID PK and unique public ID, optional legacy and category FK, partial live slug uniqueness, category and paging indexes, trigram indexes for name and description. Checks enforce nonnegative revisions, archive state and ID shape. Optional brand, featured flag and structured string attributes support catalogue compatibility without requiring inferred metadata. |
| `skus` | UUID PK and product FK. Partial uniqueness for the base SKU and per-product variant public ID. Candidate key `(product_id,id)` supports the cart FK. Eligibility and optional price columns are separate from inventory. The label, position and previous labels can change while ID and historical foreign references remain stable. Retired flag supports a missing source retirement timestamp. |
| `stock_balances` | One row per initialized SKU, using SKU FK as PK. Integral nonnegative on-hand in the current smallest unit. Availability derives from product and SKU eligibility plus this balance. No duplicated product stock counter. |
| `product_images` | UUID PK, product FK, active ordered position uniqueness. Nullable provider ID and registry evidence flag. Cover is the first active image. Old product and detached image links remain available to later reconciliation. |
| `shop_settings` | Singleton slot constrained to one. Unique stable public ID and exact delivery amount. Fee revision advances when amount changes. Configured legacy charge and zero are accepted. |
| `carts` | UUID PK and one row per customer UUID. Composite FK on account UUID and realm, reinforced by a constant customer realm check. Legacy cart and public IDs, creation dates and revision can be preserved. |
| `cart_lines` | `(cart_id,sku_id)` PK, explicit `(product_id,sku_id)` FK, unique opaque line ID and bounded positive quantity. Cart removal cleans up its lines. Product, SKU and customer references retain integrity. |

Timestamps are timezone-aware. Locally created rows get timestamps. Imported catalogue, image, cart and settings timestamps stay nullable when source values are missing. The existing identity importer supplies an insertion timestamp when historical account timestamps are absent. Those cases are explicitly flagged as target provenance and do not certify a historical date. No inferred supplier, lot, costs or movement entries are generated.

Amounts use PostgreSQL `bigint` minor units and TypeScript `bigint` for parsing, sums and multiplication. The legacy API still receives numeric BDT. The maximum supported amount or total is **৳70,368,744,177,663.99**, chosen so two decimal places survive numeric serialization. Values beyond that ceiling and more than two decimal places are rejected or held for migration review. Unit quantities are safe integers. Future orders should snapshot exact SKU ID, visible variant ID, label, price in minor units and commercial quantity before publication.

## Services and transaction boundaries

- `repository.ts` reuses the existing transaction runner and checks server-derived account UUID, realm, activation and staff role. The caller supplies an authenticated principal. Personalized queries and admin actions do not use arbitrary body IDs for authority. Catalogue reads share one repeatable-read snapshot for page and count, then load variants and images in batches.
- `customer.ts` updates fields through the existing customer validators and uses a row lock for profile updates. Staff directory search uses name, email and phone with literal substring semantics. An optional order summary reader uses the account UUID and original public ID and is only populated by fixtures in this phase.
- `catalogue.ts` uses the product row as its write fence for metadata, SKU changes and explicit stock operations. Ordinary metadata commands skip existing stock fields unless the caller supplies inventory revision. New SKUs can receive stated opening stock. Catalogue and inventory revisions reject stale writers without treating an unrelated description edit as a stock operation. The slot for an omitted variant changes to retired while its SKU, balances, past label and cart references survive. The original frontend label fallback is accepted only for an unambiguous live match in an unversioned edit. An explicit foreign or retired ID is rejected.
- `settings.ts` initializes the singleton via insert-on-conflict and checks the expected revision under a lock. The legacy default is 60 BDT. Quotes include fee revision as well as the amount, so a fee change away and back invalidates the old quote. Existing order totals live in the order snapshot.
- `cart.ts` locks in the order customer → product rows → settings for checkout preparation. Cart changes advance revision only when they change a line. Stale supplied revisions return 409. Add validates current availability under the product lock and never changes physical stock. Removal and clear are idempotent. Unavailable archived or retired lines show the original product identity and an availability explanation rather than disappearing.
- `withCheckoutCart` supplies an internal snapshot with exact totals, SKU IDs, inventory revisions and the current quote, inside the same transaction as `consume`. The caller can post order effects in that transaction in Phase 3B.4. Consumption matches captured line IDs. Later additive changes survive as a remainder, while a replaced quantity or remove/re-add has a new line ID and is left alone. Partial consumption rotates the line ID so replay cannot consume it twice. This mechanism is scoped to one cart and does not replace future order-level idempotency. Neither inventory nor payment state is changed by normal cart operations.
- Duplicate live slugs and expected revision conflicts return a controlled 409. Serialization, deadlock and lock timeouts surface a retryable conflict. No automatic external effects or transaction retries are added. A future checkout must decide whether to retry the entire transaction under its durable idempotency key.

The stock balance is the opening source for Phase 3B.4, which must post controlled ledger, hold, deduction and restoration changes against it. Phase 8 can add lot and location allocation and versioned exact conversions under D05/D20. Use one authoritative projected balance and reconcile any unknown legacy opening lots. No batch or FEFO behavior is simulated by SKU expiry.

## Images and synthetic conversion

Image associations keep explicit URL-to-ID pairs. Registry confirmation requires an explicit matching available provider record. A URL by itself or an unpaired MongoDB `imagePublicIds` entry provides no confirmation. Reordering retains matched evidence, detached records retain historical references and archiving leaves links intact. Phase 3B.5 must decide provider ownership, reuse and safe deletion with archived product and order references. This foundation performs no provider calls.

`legacy.ts` converts synthetic identity, category, product, variant, image, balance, singleton and cart records. Its reconciliation rows contain source kind, stable ID, disposition and bounded reason codes. Replays keep imported identities and relationships without overwriting later edits. Invalid account/slug/SKU relationships, pending inventory operations and conflicting singleton settings are held for review. A malformed cart is rolled back as a unit. Missing cart line IDs can be deterministically generated only after the product/SKU link is unambiguous.

| Demonstrated fixture | Outcome |
| --- | --- |
| Shared family phone with distinct accounts, saved shipping address and inactive status | Separate UUIDs with preserved public identifiers, shipping and state |
| Archived category, hidden simple product and retired variant with known ID | Links preserved. Retired stock and label remain identifiable without assigning a date |
| Provider registry pair plus URL-only legacy image and unpaired ID | Ordered cover and explicit match retained. Unknown evidence reported for Phase 3B.5 |
| Configured 72.10 BDT fee, cart revision 12 and one historical unavailable variant | Fee and revision preserved. Current totals and availability resolve by actual SKU |
| Repeated source identity, conflicting live slug, repeated variant ID, unknown cart SKU, competing settings and pending stock | Review dispositions. No partial cart, false variant association or manufactured stock event |
| Missing timestamps, stable cart-line token and older stock receipts | Nullable source dates and deterministic token where safe. Receipt evidence deferred to Phase 3B.4 and full reconciliation to 3C |

Production migration should export original values with source IDs, take a backup, hold unresolvable records, and reconcile counts and stock from that frozen export. Full importer orchestration, conflict resolution and production rollback are later work.

## API compatibility

Test-only Express requests compare the MongoDB controllers against the PostgreSQL adapters using equivalent synthetic records and actual realm authentication. The comparison harness lives under `server/tests/postgres`, outside the app import graph.

| Existing surface | Compared locally | Deferred or deliberate differences |
| --- | --- | --- |
| Customer account profile and staff directory | Authorization/status, changed shipping/phone, list metadata, IDs, dates and envelope | Real staff order summaries and published orders need Phase 3B.4 |
| Public product/category and staff catalogue reads | Counts, slug, category visibility, variant IDs, stock, dates, order, paging and invalid Boolean handling | No route cutover. Related product ordering now has a stable tie-break. Archived snapshots and optional future attributes are internal. Category admin writes are exercised at domain level |
| Settings | Configured and zero delivery charge, unauthorized writes at service level and controlled invalid input status/error code | Revision is additive in the isolated DTO. Detailed validation wording can differ for stricter exact decimal input |
| Cart `GET`, add/update/remove | Session scope, SKU identity, quantities, price totals, 401/validation/stock cases and legacy envelope | Quote and line IDs are opaque. Old in-flight checkout markers and authoritative recovery require Phase 3B.4. Clear is a service operation |
| Images and financial history | Ordered links and no fake financial summary | Cloudinary lifecycle, order snapshots, receivables, billing and historical provider remediation remain outside the mounted application |

## Migration and operations

From `server/`, first apply the original foundation and identity migrations to a guarded local test target. Then apply `npm run pg:commerce:migrate -- test`. Local targets and prerequisites are documented in [Phase 3B.1](phase-03b-01-postgres-foundation.md). Use a synthetic test DSN of the form `postgresql://<test-role>:<test-password>@127.0.0.1:<test-port>/priyopet_test` and the existing bootstrap marker. No environment file is required or changed. No new dependency was installed.

The versioned SQL and Drizzle metadata are under `server/drizzle-commerce/`. The local CLI checks the foundation namespace, identity accounts and pg_trgm before applying the commerce stream. The migration installs the composite candidate key and customer trigram indexes on the existing account table. The corresponding cart FK belongs to commerce. Previous migrations and journals are intact. Use a separate role with only the required DML grants for later deployment. Do not remove the identity candidate key while dependent carts exist. Local tests exercise fresh disposable namespaces and fixed-schema replay. Application rollback is clean because existing runtime routes never depend on the new tables. A future production rollback must preserve/replay accepted writes on the chosen authority instead of dropping new rows.

## Verification

| Check | Evidence |
| --- | --- |
| MongoDB backend | 129 passing tests |
| Frontend | 40 passing tests |
| PostgreSQL identity | 31 passing tests |
| PostgreSQL foundation | 37 passing tests, run separately from commerce |
| PostgreSQL commerce | 36 passing tests across 11 domain, 7 cart, 10 concurrency, 3 conversion/migration, 4 HTTP comparison and 1 search case |
| Total | **273 passed, zero failed** across the final runs of the five suites |
| Search | 6,000 synthetic products. Six matches, stable page of three, mixed Bengali/English and literal punctuation. After `VACUUM ANALYZE`, the single selective predicate used a trigram Bitmap Index Scan feeding a Bitmap Heap Scan. The two successful local samples measured 50 and 104 ms for the complete paged service read and 0.139 and 0.148 ms for the isolated predicate. The initial bulk-load test picked a sequential scan. Production performance remains unverified |
| TypeScript and lint | Backend production and foundation type checks, frontend and preview TypeScript checks, scoped foundation lint and browser runner syntax check passed |
| Builds and route isolation | Backend and frontend production builds passed. Frontend reported the existing Browserslist and chunk-size warnings. Production bundle scan passed for exclusion of staff preview and synthetic commerce fixtures |
| Migration | Fresh disposable namespaces and replay passed. Foundation and identity preceded commerce. Replay retained one commerce journal entry. Drizzle generation detected no schema drift |
| Legacy runtime and Chromium | Built backend started with PostgreSQL unset against a disposable MongoDB database. Local smoke verified public catalogue and protection of admin routes. Chromium opened a product page, signed in through the existing customer flow, added the product and reloaded the cart. The stored quantity was one and physical stock stayed at five |
| Repository checks | Git whitespace and new-file whitespace checks passed. The master and tracker registers still agree on 86 requirement and acceptance IDs and 12 baseline IDs. The owner register retains 24 parent decisions |

The new suites cover profile, categories, stable variants and exact money, balances/images, price and stock filtering, settings, cart mutations and revisions, SQL constraint enforcement, deterministic independent-connection races, checkout rollback, synthetic conversion, database migration replay, query plans and dual-adapter comparison.

Use `npm run test:commerce` from `server/` with the existing guarded local PostgreSQL test target and a cached local MongoDB 7.0.24 test binary for the HTTP comparison. The Chromium runner accepts local `playwright-core` and Chromium executable paths as arguments to `node server/tests/browser/commerceSmoke.cjs <playwright-core-path> <chromium-path>` from the repository root. It uses the built server, a Vite loopback origin and a disposable MongoDB instance.

Files added include `server/src/db/postgres/commerce/`, `server/drizzle.commerce.config.ts`, `server/drizzle-commerce/`, `server/tests/postgres/commerce*.ts`, `server/tests/browser/commerceSmoke.cjs` and this report. Changed files are `server/package.json`, `server/scripts/postgres.ts`, `server/tsconfig.foundation.json` and `docs/upgrade/PRIYOPET_IMPLEMENTATION_TRACKER.md`. The package scripts separate commerce from the earlier foundation suite, the local PostgreSQL script dispatches guarded commerce migrations and the foundation TypeScript configuration includes the new files.

## Owner decisions and Phase 3B.4

D03 still governs later contact identity review and shared phone handling. D05 controls inventory units, stock eligibility and lot conversion. D06/D07 govern price/amount representation beyond existing shop behavior, payment recognition and references. D10 and D14 cover asset evidence, retention, opening quantities, exception handling and migration approval. D02 governs future staff roles and financial access. D08 covers authorized environments and cutover. No existing decision was superseded.

Local verification supports beginning isolated Phase 3B.4 when authorized. Build on the shared SKU mapping, account UUID and checkout cart transaction hook. Phase 3B.4 must define durable order-level idempotency, quote verification at publication, immutable order/price/payment snapshots, atomic reservations, stock journaling, cancellation restoration and reconciliation of prior receipt markers. Preserve current payment and paid-cancellation semantics. Production integration and hosted or owner acceptance require their own evidence.
