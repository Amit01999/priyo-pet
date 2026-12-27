# Phase 2B — Checkout and inventory consistency

## Confirmed baseline and implementation plan

| Path | Confirmed issue |
| --- | --- |
| `product.service.ts`, `ProductFormDialog.tsx` | The variant stock predicate can match another array entry. Catalog updates replace the variant array without stable IDs and save stock from a stale form. Hard deletion loses inventory targets. |
| `cart.service.ts` | Cart writes replace the previous array without comparing its version. Missing and invalid selections disappear in the view, and checkout clears the entire cart. |
| `order.service.ts` | Checkout reads current catalog prices and delivery settings, but stock mutations and order creation do not share durable intent. Compensation depends on a process-local list and cannot resolve ambiguous writes. Repeated requests can race. |
| `orderStock.service.ts` | Phase 2A writes cancellation intent and guards stock credits with durable receipts. Missing targets remain pending, and credits leave a growing array on each product. |
| `Order.model.ts`, `Appointment.model.ts` | Shop references are case-insensitive and unique among active orders. Campaign references are case-insensitive and unique among active appointments in the selected campaign. Both use the configured bKash number, with separate indexes. |

The plan is to preserve inventory identities and separate metadata saves from intentional stock overrides. Checkout will allocate a durable customer-scoped request before touching stock, take an authoritative cart quote, and apply individually journaled stock movements. The same journal will resume compensations and Phase 2A cancellations. Cart completion will remove only quantities from the purchased lines. Keep the existing manual bKash policy and verify the result against standalone MongoDB with controlled concurrent operations and write failures.

## Corrected workflows

| Step | Behavior |
| --- | --- |
| Quote | Read the customer's current cart, exact SKUs, valid quantities, discounted unit prices and configured delivery charge. Present a quote version and bind the form's manual payment acknowledgement to it. Retain unknown or unavailable lines visibly so a customer can remove them. Requote on relevant changes. |
| Admission | `POST /api/customer/orders` takes the shipping details, bKash reference, acknowledgement, `checkoutKey` and `quote`. The API uses its own prices and computes the total. It creates a `Validating` order draft with a unique owner/key and one in-progress claim per customer. The reference is already protected by the active shop index. Validate the cart quote again while holding this claim to reject stale snapshots even if earlier checkouts have since finished. |
| Stock reservation | Move the draft to `Reserving`. Journal each line in stable order. The same product write checks the selected exact SKU, current prices, eligibility, nonnegative capacity, and the expected inventory revision before decrementing. If a business check declines, move to `Aborting`, compensate every applied reservation, and mark the attempt `Aborted` only after compensation finishes. |
| Order publication | After all reservations are acknowledged, one update moves the order to `Committed` and adds its initial Pending history. Only this winner attempts the existing order-received notification. The new order is visible while payment remains Pending Verification. Other unpublished states stay out of regular order reads, dashboards and payment actions. |
| Cart completion | Subtract the purchased quantities from the captured cart line IDs, then mark the draft `Completed` and release the in-progress claim. An addition to the same captured line keeps its added quantity. An absolute quantity edit or a removed and recreated line has a new ID and is retained. Unrelated lines are retained. |
| Replay | Same customer, key and fingerprint resume the same attempt and return the same published order ID. Changed shipping details, reference, notes or quote with the same key return `409 CHECKOUT_CONFLICT`. A different key cannot open a second in-progress checkout for that customer. Older callers without a key use a customer-scoped fallback based on the normalized reference, and older callers without a quote receive a current server-side draft quote. |
| Recovery | `POST /api/customer/orders/checkout/recover` accepts an optional saved key, or resumes the caller's current in-progress checkout. The browser stores only the opaque key in account-scoped session storage and also checks the authenticated cart's `hasPendingCheckout` flag. It can recover after a lost response or reload and refreshes the current cart, public stock, order history and order detail. Staff can retry a selected in-progress order from the existing shop order screen via `POST /api/admin/shop/orders/:id/recover-checkout`. |
| Cancellation and rejection | Preserve Phase 2A order, payment, audit and ownership rules. The winning action writes the existing Pending restoration marker. Recovery credits each line at most once and preserves completed credit evidence. Staff can filter checkout recovery, pending, unresolved and completed restorations. The existing Cancelled status action retries eligible restorations without new status history, notification or stock credit. |

Shop payment reference uniqueness still applies among active orders, now including draft checkouts. The same reference can still exist across campaigns, or in both shop and campaign records, or in historical cancelled rows. Staff review of a pending shop payment flags a matching active or verified campaign claim or another verified order, using case-insensitive comparison. This is an advisory signal for checking the bKash statement. It does not change campaign submission rules, disqualify historical payments, or enforce a cross-flow claim policy. Existing cancellation rules still determine which active reference claims are released. A new purchase with a new transaction reference is independent of previous checkout keys.

## SKU identity and inventory protection

- Existing variants retain their MongoDB `_id` through edits and renames. New variants receive new IDs. Product and variant selection, quantities, prices and labels are snapshotted on the order. Variant prices and stock are checked against the same subdocument predicate.
- Metadata edits merge against the current inventory revision and preserve live stock. The browser only sends an absolute quantity for a deliberately changed stock field. An authorized stock override sends `inventoryRevision` from the current admin product record with the changed counter. Older write payloads without this revision cannot overwrite stock on an existing SKU. A concurrent stock change rejects a stale override with `409`. A separate catalog revision detects another staff edit without treating purchases as catalog edits.
- Removing a variant retires its SKU and leaves its counter and identity available to historical orders. Deleting a product archives its stock document, releases its catalog slug and hides it from storefront and admin catalog listings. Cloudinary cleanup still follows the existing product deletion workflow. A disabled or archived SKU cannot be reserved. Reversals can still credit a known original SKU.
- Historical order items with a stable ID always use that exact ID. Historical items without one may use one unambiguous current or recorded past label. Missing products, missing variants, ambiguous labels and ambiguous legacy base targets remain pending with line-level reasons. No fallback credits an unrelated variant. Label reuse before Phase 2B may lack evidence, so the diagnostic process still requires operational review.

## Durability on standalone MongoDB

The order is the checkout and restoration coordinator. Each `StockMovement` document records one Reserve, Release or Restore for a deterministic order/line ID. Each product holds at most one unacknowledged movement ID. A product update records that ID, advances the revision and applies the stock delta atomically. Another request can acknowledge that product receipt in its journal and clear the product slot. Once acknowledged, the durable journal preserves deduplication. An older write can no longer match the previous product revision, including after clearing the slot. A failure before the product write leaves the movement pending. A failure after the write leaves the durable receipt available to recovery. The database is never asked to perform a multi-document transaction.

Stock becomes available again after a fully compensated checkout or a successful cancellation credit. During an outage an unfinished attempt can temporarily hold stock. A returning customer can resume it automatically, and staff can retry it from the recovery filter if the customer does not return. A lost cart-write response is safe because consumption removes or rotates the exact captured line IDs. Phase 2A product receipt arrays remain readable as legacy evidence, and Phase 2B never appends to them. New evidence lives in the movement collection, with no TTL or cleanup during Phase 2B. A completed or abandoned attempt must have its deduplication evidence retained while replay is possible.

| Collection | Schema and index changes |
| --- | --- |
| `orders` | Draft and completion states, customer checkout key, request fingerprint, quote, in-progress flag, captured cart line IDs, and restoration issue. Unique partial owner/key and owner/in-progress indexes. Nonunique checkout and restoration state indexes and a collated reference/status index. Existing active-reference index stays in place. |
| `products` | Inventory and catalog revisions, archived timestamp, one pending movement ID, and variant enabled, retired and previous label fields. Legacy restoration receipt field remains readable. |
| `carts` | Cart revision and stable line IDs. Older carts gain line IDs on use through a conditional cart write. |
| `stockmovements` | `_id` is `orderId:kind:lineIndex`. Product and order IDs, kind, state, planned product revision, issue and timestamps. Indexes on order and state/update time. |
| `appointments` | Nonunique collated reference index for staff duplicate detection. Existing booking and payment indexes are retained. |
| `shopsettings` | Concurrent first reads converge on one known ID. Existing settings are used first. Defaults and charging rules remain the same. |

## Read-only reconciliation

Run these queries only against an isolated, authorized copy using read-only access. Use identifiers, status and inventory quantities in findings. Avoid exporting payment references, contact information or shipping details. Results are review candidates.

| Check | Read-only method |
| --- | --- |
| Negative or corrupt quantities | Find `products` with `stock: { $lt: 0 }` or `'variants.stock': { $lt: 0 }`. Review top-level and nested quantities, including archived data. Include missing or nonintegral quantities if auditing imports. |
| Invalid product and variant links | Unwind `orders.items` and `carts.items`. Join to `products` by `items.productId`. Report missing products and rows where a present `variantId` is absent from the full variant array. Respect retired IDs as valid reversal targets. Inspect historical labels using current and previous labels, and flag zero or multiple matches. |
| Duplicate checkouts and reference candidates | Group by `customerId` and `checkoutKey` for new orders. Separately group order claims and appointment claims by normalized reference using collation or consistent normalization. Return matching IDs, decision state and counts. Active duplicates, historical cancelled reuse and separate campaign claims carry different implications. |
| Pending or unresolved credits | Read Cancelled orders with `stockRestorationStatus: 'Pending'`, `stockRestorationIssue`, and their Restore movements. Compare expected lines with Applied movement IDs and legacy Phase 2A receipts. An absent legacy restoration marker is not evidence of a missing credit. |
| Interrupted deductions or compensations | Read orders in `Validating`, `Reserving`, `Aborting` or `Committed`. Read their movements by `orderId`, and join any product `inventoryOperation` to the matching movement `_id`. Compare movement states to final order state. `Committed` identifies successful publication with unfinished cart cleanup. |
| Historical discrepancy | Compare order snapshots, still-known SKU identities, and staff inventory records. Status history and current stock alone cannot reconstruct prior adjustments, overwritten values, physical counts or earlier release outcomes. |

Start with these read-only inventory and recovery queries in `mongosh` on the authorized copy.

```javascript
db.products.find(
  { $or: [{ stock: { $lt: 0 } }, { 'variants.stock': { $lt: 0 } }] },
  { stock: 1, 'variants._id': 1, 'variants.stock': 1 }
)
db.orders.find(
  { $or: [{ checkoutInProgress: true }, { stockRestorationStatus: 'Pending' }] },
  { checkoutState: 1, checkoutFailure: 1, stockRestorationStatus: 1, stockRestorationIssue: 1, updatedAt: 1 }
)
db.stockmovements.find(
  { status: 'Pending' },
  { productId: 1, orderId: 1, kind: 1, plannedRevision: 1, issue: 1, updatedAt: 1 }
)
```

## Files changed

| Area | Paths |
| --- | --- |
| Inventory and checkout persistence | `server/src/models/{Appointment,Product,Cart,Order,StockMovement}.model.ts`, `server/src/config/{constants,db}.ts` |
| Business services | `server/src/services/{checkout,stockMovement,cart,product,order,orderStock,customerAdmin,shopSettings}.service.ts` |
| HTTP entry points | `server/src/{controllers/{cart,order,adminShopOrder}.controller,routes/{customer/order,admin/shop}.routes,validators/{cart,order,shopCatalog}.validators}.ts` |
| Storefront and account | `src/pages/{shop/{Checkout,ProductDetail},account/AccountOrders}.tsx`, `src/components/shop/{CartContent,ProductCard}.tsx`, `src/lib/{checkoutAttempt,shopQueries}.ts`, `src/lib/api/{types,shop.api,adminShop.api}.ts` |
| Staff UI | `src/components/admin/{ProductFormDialog,ShopOrderDetailDialog}.tsx`, `src/pages/admin/{AdminProducts,AdminShopOrders}.tsx`, `src/lib/productInventoryEdit.ts` |
| Verification and report | `server/tests/{integration/phase2b.checkout.test,frontend/checkoutInventory.test,setup}.ts`, `docs/upgrade/phase-02b-checkout-inventory.md` |

## Verification

`phase2b.checkout.test.ts` adds 22 backend cases. They include exact variant deduction, last-unit and same-key races, competing checkout keys on an old quote, publication and inventory write interruptions, compensations, cart write interruption, concurrent cart edits, product edits during checkout, archived SKU cancellation, legacy receipt recovery and staff reference review. `checkoutInventory.test.ts` adds three frontend cases for account-scoped replay keys, intentional stock changes, and customer/storefront query invalidation. The Phase 1, Phase 1.1 and Phase 2A assertions remain in the suites.

| Check | Result |
| --- | --- |
| Full backend suite | **PASS**. 104 passed, 0 failed across 18 files, using isolated standalone MongoDB 7.0.24. |
| Full frontend suite | **PASS**. 13 passed, 0 failed across 3 files, including the browser storage fallback assertion. |
| TypeScript | **PASS**. Frontend application and Vite tooling projects and backend no-emit checks. |
| Production builds | **PASS**. Express TypeScript emit and Vite production build. Vite reported existing Browserslist data and chunk-size warnings. |
| Static checks | **PASS**. Focused ESLint on changed frontend files and Git whitespace checks. |
| Local Chromium | **PASS**. The production SPA and compiled API used generated accounts, standalone MongoDB, disabled mail and blocked nonlocal browser requests. Verified store checkout, lost-response recovery across reload, cart consumption, stable variant ID and live stock during a stale editor save, customer cancellation, unresolved restoration filtering, and staff retry of an interrupted credit to a renamed variant. |
| Production behavior | **UNVERIFIED**. Hosted topology, operating load, historical production data, actual bKash transfers and SMTP delivery were outside local verification. |

## Deployment, performance and future PostgreSQL work

- Release the API and SPA together and drain older API writers first. Older writers can change inventory or append legacy receipts without the new product revision and journal protocol. They can also expose drafts or ignore their unique claims. Keep scripts that directly change product or cart counters out of the live write path. Startup waits for the new indexes. Existing records use default compatibility paths, with no required environment variable, dependency, replica set or historical backfill. Verify indexes and the existing bKash configuration in an authorized deployment environment before accepting orders.
- A SKU movement uses several single-document writes, and a busy product serializes its outstanding receipt. Concurrent callers can help acknowledge a prior write. Sustained contention can return a retry response. Keep movement records in the dedicated collection and plan retention using explicit retry and audit guarantees. Archived SKU identity and recorded aliases also need a retention policy tied to historical refunds or cancellation review.
- Recovery requires a reachable MongoDB. If a customer does not return and nobody retries the authorized recovery action, interrupted holds remain visible and pending. Existing best-effort post-commit email retains Phase 2A's possible lost dispatch on interruption. Live merchant transfers, SMTP delivery and hosted topology remain outside local verification.
- A future PostgreSQL implementation can enforce the owner/key, active reference policy, SKU and movement identifiers with relational constraints. Keep immutable order item snapshots and separate payment, fulfillment, cancellation and restoration audit fields. Use transactions to compose inventory, publication and cart changes where appropriate, while preserving the same idempotency contract and historical reconciliation evidence.
