# MongoDB to PostgreSQL migration strategy

## Identity, transport and repeatability

Export a consistent snapshot to restricted encrypted staging with collection inventory, UTC cutoff, topology evidence, mapping version, SHA-256 manifest and source type hints. Preserve BSON or canonical Extended JSON, including missing versus null, exact double/decimal representation, array positions and dates. Use deterministic target UUIDs keyed by a fixed source namespace and canonical key. Keep existing 24-hex public IDs, slugs and order numbers. Embedded child keys include parent and stable child ID, or position and frozen source digest where IDs are absent. New objects on compatibility routes can receive a generated 24-hex public ID alongside the internal UUID.

Import into isolated staging in dependency order and bounded batches. Checkpoint source range, mapping version and manifest digest. A rerun with the same digest produces the same normalized rows and exception set. Same-key conflicting payloads require an explicit new staged source version. Separate batch retries from writable promoted data. Retain audited exception disposition and source provenance. Validate constraints and promote only against reconciled artifacts.

## Collection mapping

| MongoDB source | PostgreSQL transformation and disposition |
| --- | --- |
| `admins` | `actors`, `staff_accounts`. Preserve email display/key, role, activation, generation and known verifier/slot/asset provenance. Copy bcrypt hash exactly. |
| `customers` | `actors`, `customer_accounts`. Preserve exact profile, status, hash, original timestamps and account ownership. No automatic CRM link. |
| `refreshtokens` | Count active/revoked/expired by staff in the approved rehearsal. Plan coordinated invalidation. New login recreates `auth_sessions` and rotations. |
| `customerrefreshtokens` | Same cutover in the customer realm. Retain authorized aggregate metadata only. Never export active credentials into operational PostgreSQL. |
| `campaigns` | `campaigns`, `campaign_days`, `campaign_slots`. Convert date map and virtual slots with the published configuration. Preserve slug, venue, windows and disabled dates. Reconcile parsed Dhaka timestamps and inactive or out-of-range history. |
| `appointments` | `campaign_appointments`, `receivables`, `payment_claims`. Carry guardian, pet, vaccination text, consent version, registration source, date/time, slot, payment and decision snapshots. Legacy checkboxes do not supply new communication opt-in. |
| `slotblocks` | `campaign_slot_blocks`. Resolve campaign/day/slot, preserve reason and known actor. An invalid or overlapping legacy block/booking pair requires a protected exception and a write hold for that schedule. |
| `categories` | `categories`. Preserve archive state, effective catalogue slug and historical links. |
| `products` | `products`, `skus`, `sku_label_history`, `product_images`, opening `stock_batches`/`stock_balances`/`inventory_events`. Preserve revisions, retired IDs, base/SKU semantics, aliases and ordered image pairs. Capture current and old receipt fields in restricted evidence. |
| `productimageassets` | `assets`. Retain scoped Cloudinary ID, URL, uploader and evidence/state. Keep objects in place. Do not infer ownership from URL or mismatched legacy ID arrays. Include historical order image references in eligibility checks. |
| `carts` | `carts`, `cart_lines`. Preserve revision, quantities, line identity and unavailable entries. Derive keys for missing legacy IDs after resolving pending checkout cleanup. Preserve invalid targets as unavailable and removeable. |
| `orders` | Public orders to `orders`, `order_items`, `order_status_events`, `receivables` and `payment_claims`. Keyed attempts, including unpublished/aborted, to `checkout_attempts`. Preserve chronological and array order, legacy actors, variant references, original prices, shipping/fee and verified evidence. Drain or record scoped cart cleanup on published Committed attempts. |
| `stockmovements` | `legacy_stock_recovery` preserves original key/state, kind, planned revision, product/line references and restricted evidence. Use the snapshot/exception catalogue for raw markers and unresolved or missing identities. Preserve applied dedupe keys for eligible retries; no retrospective replay into opening balances. |
| `shopsettings` | `business_settings` effective oldest actual source row, or existing default 60 BDT if none. Inventory historical duplicate rows and record the effective ID/value. Initialize a separate campaign fee key from the current server constant (70 BDT) without updating any historical amounts. |
| `operationguards` | Capture key, timing and disposition in `migration_exceptions` and restricted evidence. Resolve campaign/asset uncertainty separately before enabling affected writers. Never turn a held lock into a successful operation marker. |

Maintain cookie names and paths, response fields and types, pagination, sort semantics and error codes including 400/401/403/404/409 via persistence-neutral DTOs. Preserve encoded bcrypt hash with unchanged authentication behavior. Reconcile missing inactive flags against existing access semantics and compare legacy Mongo collation with target normalization using Bengali and case-folding fixtures. Planned cutover signs everyone out once with a new auth epoch and preserved passwords. Rehearse expired cookies, logout and rollback. Keep old invoice/ticket rendering eligible using original inputs and order/campaign IDs with the current authorization gates. The source generates those PDFs on demand. Do not manufacture issued historical files or hashes for bytes never stored.

## Opening inventory

1. Reconcile real pending checkouts and compensation in an authorized source window. Classify pending, applied, declined, recoverable, unresolved and orphaned journals by source line and product receipts. A pending row plus a product marker can already reflect a stock write.
2. Preserve source SKU saleable stock exactly. When holds are independently provable, opening on-hand equals saleable plus proven holds and reserved equals the hold. Require a known reserve with an eligible outstanding order and no independent issue or release. Otherwise preserve observed stock with the ambiguity tracked. Never reconstruct physical quantity or lot costs from historical aggregate orders.
3. Preserve restoration eligibility and one-time credit evidence. Add an explicit recovery entry or block affected writes if an unresolved deduction, missing association or historical status would allow a duplicate credit. Unknown costs, missing/ambiguous variants and unsupported historical discounts remain evidence. Only authorized staff can resolve them after review.

## Migration sequence

| Step | Action and artifact | Gate |
| --- | --- | --- |
| 1. Source inventory | In separately authorized scope, inspect topology, version, indexes, volumes, writers, legacy field distribution, guard queues and asset ownership. | Sanitized inventory and approvals. No real-data operations in 3A. |
| 2. Backups | Produce and practice isolated restore of Mongo snapshot with hash manifest. Inventory external assets and target backup plans. | Restorable source and agreed operational targets. |
| 3. Target schema | Apply reviewed PostgreSQL migration artifacts in Phase 3B. Deploy versioned repository adapters. | Fresh database and schema upgrade verified independently, with minimal credentials. |
| 4. Isolated rehearsal | Use synthetic fixtures first, including malformed legacy and interruption cases. Close outbound providers. Repeat under source-like sizing and only use authorized masked rehearsal data if available. | Deterministic output, fault proofs and measured duration. |
| 5. Data conversion | Stage, map records, split embedded documents and classify exceptions as above. | Repeatable counts, digests, source provenance and unchanged original history. |
| 6. Integrity | Reconcile IDs, amounts, stock, dates, statuses and ownership. | Documented dispositions and zero unexplained divergence. |
| 7. Compatibility | Run both adapter contract suites plus browser, builds, concurrency and cutover auth tests. | Baseline feature parity with PostgreSQL proof. |
| 8. Final source freeze | Gate application/admin writes, maintenance tasks, uploads and scheduled workers. Drain or account for requests and recovery. Take final consistent snapshot. Fence source credentials for business writers. | Validated cutoff and no remaining business writers. Explain volatile session TTL separately. |
| 9. Cutover | Apply final manifest, compare evidence, switch routing behind closed write gate, perform authorized read smoke, rotate auth epoch and open PostgreSQL writes. Enable external jobs after dedupe verification. | One write authority and documented rollback boundary. |
| 10. Reconcile and close | Observe business metrics, stock and payment changes, checkout recovery, contention and outbox. Keep Mongo recovery point and PostgreSQL change/export journal through the defined window. | Authorized sign-off and enacted rollback or forward recovery if triggered. |

Default to a bounded write freeze for standalone. Change streams can speed rehearsal or catch-up only if actual topology supports them and resume, delete handling and final watermark parity are proven. Keep the final write fence in either case. [MongoDB change streams](https://www.mongodb.com/docs/manual/changestreams/) · [MongoDB snapshot tooling](https://www.mongodb.com/docs/database-tools/mongodump/) · [Validation and rollback](07-validation-and-rollback.md)
