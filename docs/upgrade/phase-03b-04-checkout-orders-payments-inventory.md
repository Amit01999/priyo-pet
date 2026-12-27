# Phase 3B.4 · PostgreSQL checkout, orders, payments and inventory

## Scope and existing behavior

The isolated PostgreSQL shop uses the existing identity account, relational catalogue, SKU, cart, fee settings and stock balance. PostgreSQL receives no operational Express traffic. MongoDB continues to serve the website, customer portal, staff portal and notifications.

Implementation evidence came from `checkout.service.ts`, `order.service.ts`, `orderStock.service.ts`, `stockMovement.service.ts`, `Order.model.ts`, the customer and staff order controllers, `paymentWorkflow.ts`, shop catalogues and customer summaries. The Phase 2A, 2B, 2C and 3B.1.1 reports document the MongoDB guards and recovery policies. The revised architecture, finance, compatibility and acceptance documents under `phase-03a-v2`, owner requirement and implementation registers, audit closure matrix, identity and commerce reports and staff UI handoff informed the integration boundaries.

The current shop takes a manually entered bKash reference. Checkout deducts stock and places a Pending order with payment Pending Verification. Staff can verify, reject or advance an eligible order through fulfillment. Customer cancellation is limited to a pending order. Stock is returned on eligible cancellation or rejection. A later cancellation of a paid order preserves the Verified payment and its invoice eligibility. The MongoDB draft and receipt recovery mechanics exist because the operational deployment supports standalone MongoDB.

## Database and API boundaries

Phase 3B.4 adds the `priyopet_sales` namespace. The `priyopet_commerce` namespace remains the catalogue, cart and balance authority. Internal UUIDs enforce joins. Customer and staff realm constraints bind ownership and decision authority, and public 24-hex identifiers stay available for response serialization. Original order numbers remain intact on import. New order numbers retain `PP-YYYYMMDD-XXXXXXXXXX`, with the date segment retaining the existing UTC implementation.

```mermaid
erDiagram
  IDENTITY_ACCOUNT ||--o{ ORDER : customer
  IDENTITY_ACCOUNT ||--o{ PAYMENT_DECISION : staff_actor
  IDENTITY_ACCOUNT ||--o{ CHECKOUT_ATTEMPT : owns
  ORDER o|--o| CHECKOUT_ATTEMPT : committed_result
  ORDER ||--|{ ORDER_LINE : snapshots
  SKU o|--o{ ORDER_LINE : stable_inventory_target
  ORDER ||--|| PAYMENT_CLAIM : submitted_evidence
  PAYMENT_CLAIM ||--o| PAYMENT_DECISION : resolution
  ORDER ||--o{ ORDER_HISTORY : lifecycle
  ORDER ||--o{ NOTIFICATION_INTENT : pending_dispatch
  ORDER o|--o{ RECONCILIATION : source_exception
  SKU ||--|| STOCK_BALANCE : current_on_hand
  SKU ||--o{ STOCK_MOVEMENT : journal
  ORDER_LINE o|--o{ STOCK_MOVEMENT : deduction_and_restoration
```

| Structure | Integrity and retention |
| --- | --- |
| `orders`, `order_lines`, `order_history` | Immutable amount, recipient, product, variant and image snapshots. Order lifecycle fields remain mutable through the workflow. Historical line and audit rows are append-only. SKU and product composite FKs retain the original inventory target even after archival. An unmatched legacy line retains the source IDs and can have a null SKU link. |
| `shop_payment_claims`, `shop_payment_decisions` | One claim per order. One append-only decision per claim with operator UUID, public ID, date and rejection reason when available. Deferred database checks require the final decision and claim state to agree. The claim and normalized reference are immutable. |
| `checkout_attempts` | Unique customer and request key. Committed attempts must point to an order owned by the same account. Imported Held and Aborted attempts have no published order. At most one Held attempt per account. |
| `inventory_movements` | Append-only signed quantities, exact before/after balances for applied effects, SKU UUID, effect key, attribution, revision and provenance. Per-line uniqueness limits deduction and restoration to one each. Triggers require the matching order line quantity, original deduction and applied balance when applicable. |
| `order_reconciliation` | Restricted source exception evidence, original receipt markers and unresolved line positions. Staff recovery lists expose bounded IDs and reason codes. Financial or private raw evidence is excluded from general operational responses. |
| `order_notification_intents` | Unique order/event intent, initially Pending. The transaction stores the intent only. Provider dispatch and delivery remain separate. |

## Checkout and recovery

1. Parse the existing checkout input, normalize recipient data and validate the customer realm and active account. Lock the customer account.
2. Resolve a matching committed request by customer UUID and checkout key before reading or locking the cart. Scope the operation to shop checkout. The fingerprint covers normalized shipping fields, notes, payment reference, attestation and the originally submitted quote. A legacy request with no UUID derives its key from the case-insensitive reference, as in MongoDB. A different payload under the same key returns a controlled 409.
3. Use `withCheckoutCart` to lock products in UUID order, read the selected SKUs and acquire the fee row. Compare the quote against the live cart, SKU and inventory/catalogue revisions and fee revision. A fee change away and back invalidates a prior quote. Older clients that omit the quote still use live eligible prices and quantities. Storefront category visibility and existing cart eligibility remain separate. The cart requires an enabled, non-archived product and a valid purchasable SKU.
4. Use integer poisha for all transaction arithmetic. `priceDiscounted` remains the charged price, including zero and values above regular. Savings are recorded only for positive regular-minus-selling differences. Amounts and supported JSON serialization use the Phase 3B.3 ceiling of 70,368,744,177,663.99 BDT. New orders always require manual payment submission and review, including any legitimate zero total. Abnormal historical totals remain subject to reconciliation.
5. Publish the order, line snapshots, claim, movements, balance and inventory revisions, cart consumption, initial history, notification intent and successful idempotency result in one PostgreSQL transaction. The cart matches captured line identities. Queued edits see the committed cart and later additions survive. An intermediate failure rolls back every write. There is no separate hold that subtracts the same stock twice.

Pending new attempts exist only as an in-flight database transaction. A known rollback leaves no committed attempt, stock effect or cart loss. A matching key can be retried after reviewing any stale quote. An uncertain acknowledgement causes one fresh, owner-scoped durable lookup. Checkout never repeats the whole write inside the same invocation after an uncertain commit. When a durable result is not yet visible, the caller can retry using the same key. Imported unresolved or aborted attempts retain their state and are reviewed through reconciliation. They are excluded from customer history and business totals.

Lock order is owner, products by UUID, settings, normalized reference fence and SKU effects in UUID order. Order actions lock the acting account and target order before obtaining product fences. Catalogue operations share the product fence. A timeout, deadlock or serialization conflict is surfaced as a controlled retry path where classified. Transactions do not call SMTP, Cloudinary or any payment provider.

## Order and payment transitions

| From | Payment before | Action and actor | Result | Inventory and history |
| --- | --- | --- | --- | --- |
| Checkout | Customer claims payment | Active customer submits an eligible cart | Pending / Pending Verification | One deduction per order line, initial history and received intent |
| Pending or legacy Approved | Pending Verification | Active admin or superadmin verifies | Approved / Verified | No stock effect. One decision and verification intent. History only if order status changes |
| Pending, Approved or legacy Processing | Pending Verification | Active admin or superadmin rejects | Cancelled / Rejected | Restore original eligible deductions. One decision, cancellation history and rejection intent |
| Pending | Any original state allowed by existing rule | Owning active customer cancels | Cancelled / original payment | Restore original deductions. One cancellation history |
| Pending, Approved or Processing | Any original state allowed by existing rule | Active admin or superadmin cancels | Cancelled / original payment | Same stock and history rules. Verified payment and original operator remain available |
| Pending | Verified, possible on legacy history | Staff advances status | Approved / Verified | One history change, no additional deduction |
| Approved → Processing → Shipped → Delivered | Verified | Staff advances one legal step | Requested next status / Verified | One history change, no stock effect |
| Cancelled | Original state | Eligible repeat or explicit restoration retry | Cancelled / original payment | Reuse the committed effect and original history. Pending imported credits require proven unmatched deductions |
| Shipped, Delivered or Cancelled | Any | Any other transition | Rejected | No new business effect |

Reference normalization trims and folds case. An active shop claim is unique within the `shop:bkash` namespace. Cancelling releases its active claim, and the verified decision remains unique for that normalized shop reference so later submission cannot recognize it again. Staff detail flags prior verified shop evidence and optionally checks a campaign reference through an injected read contract. A campaign match remains advisory. Existing historical duplicate financial evidence is held for D07 review. Future invoices should reference the existing claim/decision as the source payment and add allocations through the later billing phase.

## Inventory and historical conversion

All Phase 3B.3 catalogue stock writes use the same journal. A new SKU records its opening balance, an existing SKU changes only through an explicit revision-checked adjustment, and a normal metadata edit cannot overwrite stock. The migration captures existing Phase 3B.3 balance rows once as opening snapshot evidence. Imported MongoDB opening balances come from the collection snapshot, and historical movement entries have null applied before/after balances. Historical receipt rows therefore contribute zero to the current-balance reconciliation expression. For a current balance, compare `opening + sum(applied deltas)` to `stock_balances.on_hand`.

The MongoDB order converter takes synthetic order, movement and product receipt inputs. It preserves IDs, prices, snapshot images, process state, original dates and staff attribution when available. Source fields that were absent remain null. Exact SKU IDs take precedence. A label fallback requires exactly one candidate on the original product, including past labels. Applied `Reserve` and `Restore` records or a matching original durable receipt become historical evidence only. A completed credit is never executed again. An eligible pending credit can resume for the identified uncredited line. Missing SKU links, conflicting records, pending source drafts and ambiguous balance proofs are held for D14 review. No inferred refund, purchase, cost, physical count or past inventory movement is generated.

The reconciliation read includes source and target counts, item counts, amount totals, gross verified payments, paid cancellations, rejected payments, held attempts, pending/completed restoration counts and SKU balance mismatches. Review output and authorized resolution are separate. Before advancing a real migration, run both source and target diagnostics on the same frozen export and resolve each exception through 3C approval. Pre-Phase 3B.4 missing historical timestamps and the timing of interrupted MongoDB cart cleanup require explicit source evidence.

## Reads, invoices and notification intents

Customer reads are owner-scoped. Staff detail, search, date filters, dashboard counts and directory purchase summaries require a valid staff principal. Customer order and dashboard totals exclude unpublished attempts. The existing dashboard field `revenue` is a wire-compatible label for gross verified shop payments, including paid cancellations. It is separate from refunds, earned revenue and profit. When an old verified payment amount is missing, the existing reporting fallback uses the original order total. Phase 9 and Phase 11 own accounting and revenue recognition.

The invoice read uses the same eligibility predicate as MongoDB and returns stored snapshots. A verified historical cancellation remains eligible. The existing PDF generation and production endpoint remain in place. The isolated adapter returns eligible data for a future route integration, and current historical orders may have no separately recorded purchaser contact fields.

One intent is stored per order receipt, verification or rejection. Transaction failure rolls it back and a repeated operation cannot duplicate it. A send occurs outside the transaction in a later worker. Phase 10 will need a leased claim, bounded retries, consent recheck at dispatch and uncertain-delivery handling using provider evidence. A failed or unconfirmed send leaves the committed order decision intact. Exactly-once external delivery is unavailable from this design alone.

## Migration and verification

Apply the guarded local migrations in order `pg:migrate`, `pg:identity:migrate`, `pg:commerce:migrate`, `pg:sales:migrate`. The sales stream uses versioned Drizzle SQL and metadata under `server/drizzle-sales`, with separate journal `priyopet_sales_migrations`. The SQL includes trigger and opening-snapshot statements alongside generated structure. Existing migration files remain intact. Deploy the sales migration before using the updated isolated catalogue writers. Locally the migration validates foundation, identity and commerce exist. Ordinary DML requires no superuser rights. Production rollout and rollback remain separately approved.

| Compared endpoint behavior | Isolated verification boundary |
| --- | --- |
| Checkout, customer list/detail and cancellation | Same app-level envelope, states, price fields, ID format, date shape and stock effects under equivalent inputs. PostgreSQL quote values are opaque to callers and unpublished source attempts require a different recovery workflow |
| Staff listing, approval, rejection and status updates | State rules, amounts, authorization, decision attribution and stock effects. Repeat restoration can return the committed order without new writes |
| Customer purchase summaries and dashboard | Existing gross verified definitions, including historical cancellations. Staff views use ordered batched snapshot reads |
| Invoice | Eligibility and owner scoping. Current legacy adapter renders a PDF and isolated SQL adapter returns the verified invoice data contract |

SQL order lookups currently return 400 for malformed public identifiers, while the matching MongoDB order lookup returns 404. SQL recovery requires a saved key to return a committed result. The legacy recovery route also supports finding the caller's single unfinished checkout with no key. The SQL staff reconciliation read lists imported holds and their reasons for review. Phase 3B.6 must settle the wire contract and cart indicator for these cases before mounting routes.

| Suite | Result |
| --- | --- |
| Existing MongoDB backend | 129 passed against isolated MongoDB. The cached 7.0.24 binary ran where older tests requested 6.0.14 |
| Existing frontend | 40 passed |
| Existing PostgreSQL foundation | 37 passed, including unit/compatibility, transaction/capacity and search runs |
| Existing PostgreSQL identity | 31 passed |
| Existing PostgreSQL commerce | 36 passed unchanged |
| New PostgreSQL sales | 35 passed across 9 checkout/workflow, 17 concurrency, 5 migration and reconciliation, 3 comparison and 1 query-plan test |
| Total | **308 passed, zero failures in the final suite runs** |
| Migration replay and generation | Foundation, identity, commerce and sales applied in order. Reapplying sales retained one journal entry. The generator reported no schema changes |
| Builds and static checks | Frontend and preview TypeScript, backend and PostgreSQL foundation TypeScript, the production builds, scoped lint and whitespace checks passed. Frontend build retained the existing Browserslist and chunk warnings. Production bundle scan found no staff preview or sales fixture code |
| Runtime and Chromium | With PostgreSQL unset, the built backend started on loopback against disposable MongoDB. A local Chromium customer signed in, reloaded a cart, checked out using a synthetic reference and saw Pending Verification. A staff browser verified the payment, reopened the Approved order and cancelled it. Persisted payment remained Verified and stock returned from four to five exactly once |

The concurrency tests observe independent PostgreSQL sessions queued behind known row locks before releasing either request. They verify competing payment decisions in both orderings, customer/staff cancellation, one remaining SKU, duplicate checkout, quote changes, edits and restoration. A controlled database trigger fails the second stock effect and a separate trigger fails intent creation. Both failures roll back all related writes. The connection tests terminate a real PostgreSQL session before commit and simulate an acknowledgement loss after a verified commit. They check stock, persisted result, idempotency, payment claims, order history and intent counts. An early SQL run found a missing schema declaration in the generated migration. Adding the explicit declaration resolved that setup failure. No earlier assertions were changed.

On 3,000 synthetic orders and historical movements after `VACUUM ANALYZE`, the selective owner history query used `sales_owner_history_ix` in 0.095 ms, a reference substring used `sales_claim_search_ix` in 0.095 ms, SKU movement history used `sales_movement_history_ix` in 0.060 ms and the per-owner summary used `sales_owner_history_ix` in 0.902 ms. These are server execution times for selected query shapes. Broader filters across multiple joined fields and production dataset skew require later review.

## Files and follow-up

New paths include `server/src/db/postgres/sales/`, `server/drizzle-sales/`, `server/drizzle.sales.config.ts`, `server/tests/postgres/sales*.test.ts`, `server/tests/postgres/salesFixture.ts` and this report. Existing isolated commerce files `cart.ts`, `catalogue.ts`, `legacy.ts` and `repository.ts` integrate quote and journal behavior. `server/tests/postgres/commerceFixture.ts` supplies the new dependency without changing the prior assertions. The CLI, package scripts, foundation TypeScript config, Chromium runner and tracker were updated. No new dependency or operational route was added.

D02 governs future role and financial access. D05 and D20 govern units, FEFO and return disposition. D06 governs accounting recognition and rounding. D07 governs cross-domain bKash policy and historic duplicate review. D08 requires approved environments and cutover. D10 governs historical image and private data retention. D14 governs exception repairs, source freeze and rollback evidence. Phase 3B.5 should supply the campaign reference lookup and retain historical image references by explicit asset evidence before any provider cleanup. Phase 3B.6 owns route cutover parity and Phase 3C owns real migration rehearsal and acceptance.

The locally verified foundation is ready for isolated Phase 3B.5 when authorized. Remaining release gates cover real legacy data, unresolved payment and receipt evidence, authorized staging, production operational roles, private document access and notification dispatch. They require their own acceptance evidence and owner decisions.
