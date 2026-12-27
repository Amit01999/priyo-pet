# Commerce and checkout parity

The public catalogue, administrative catalogue, customer directory and checkout keep their current React consumers and URL contracts. Existing client DTOs use public Mongo-shaped identifiers. The PostgreSQL adapter serializes stable public identifiers, creates new public identifiers for new records and retains PostgreSQL UUIDs for internal relationships. Price and stock filters use the same eligible SKU. Historic variant labels and order prices remain attached to order lines independent of future catalogue edits.

## Contract behavior

| Domain | Preserved behavior | PostgreSQL-specific boundary |
| --- | --- | --- |
| Customer directory | Search, page/limit, profile fields, visible order history and gross verified spend | Excludes held attempts and unrecognized financial records. Paid cancellations remain verified |
| Catalogue | Category CRUD, public category/activity rules, searchable paged products, variant availability, admin archive | Stable tie-breaks, variant ordering and optional DTO fields need consumer fixtures. Product archive keeps reconciliation references |
| Product edit | Stock revision, stable variant IDs and metadata-only edit | A changed image URL array requires the current `catalogRevision`. Same-array and omitted image edits have no detach side effects. Provider keys come from verified asset records |
| Settings | Existing delivery fee and merchant configuration | Prices and fee are serialized as numeric BDT. Integer poisha and setting revisions drive quote validation |
| Cart | Owned cart, current prices, add/change/remove and count | Cart and setting revisions supplement the existing response. Quote is opaque and covers current conditions. `hasPendingCheckout` means the owner has an imported hold |
| Checkout | Server prices, existing fee and manual bKash. Same owner and key recover the original committed order | PostgreSQL commits cart, attempts, decision evidence, stock and order in one transaction. Uncommitted transactions remain invisible to reads |

## Checkout recovery

| Scenario | Route outcome |
| --- | --- |
| Correct owner, saved key, committed SQL result | 200 with the original order, no additional stock effect |
| No key, owner has no live hold | 404, irrespective of historical orders |
| Keyless or keyed owned imported hold | 409 `CHECKOUT_IN_PROGRESS` with safe retry/review wording |
| Key belongs to another customer or is absent | 404 with no ownership disclosure |
| Same key with changed checkout contents | 409 `CHECKOUT_CONFLICT` |
| Imported attempt with conflicting evidence | Staff checkout recovery filter exposes a minimal discriminated record. Recovery returns 409 and leaves derived balances and history intact |

An imported hold is deliberately excluded from published order lists, customer summaries and sales metrics. Existing React order rows assume a published order shape. 3B.6B must bind the discriminated recovery row before any future SQL response is consumed by the staff UI. D14 and 3C govern source proof, disposition and approved reconciliation. An atomic SQL transaction in progress publishes no placeholder order or flag to other sessions.

## Missing and stale quotes

Existing clients can omit a quote and the server resolves authoritative prices and delivery again at submit time. A supplied stale quote fails with `CHECKOUT_QUOTE_CHANGED` and does not deduct or publish anything. A change away from and then back to a previous amount does not make the old quote valid again. Same-key replay of a successful request returns its immutable snapshot. Enforcing quotes for every client is a rollout and business decision under D06/D07. Existing tests in `sales.checkout.test.ts` and `commerce.cart.test.ts` add concurrency and fee-reversion evidence to the HTTP tests.
