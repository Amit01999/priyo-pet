# Phase 3B.1.1 payment rejection concurrency verification

## Original observation and conclusion

The [Phase 3B.1 report](phase-03b-01-postgres-foundation.md#results) records an earlier run where both calls fulfilled, followed by a passing full run. The affected test was `rejects an eligible order and restores stock once despite duplicate rejection` in [phase2a.orderWorkflow.test.ts](../../server/tests/integration/phase2a.orderWorkflow.test.ts). The original code called the service twice in parallel and checked the number of fulfilled promises.

```ts
const results = await Promise.allSettled([rejectOrderPayment(id, admin, 'Mismatch'), rejectOrderPayment(id, admin, 'Other')]);
expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
```

The short-circuit recovery path makes the assertion timing-sensitive. A stale request that read the original pending payment loses the conditional update and returns `409`. A request that reads the committed rejection before stock recovery finishes can legitimately finish that recovery and return success. After recovery completes, a fresh rejection attempt returns `409`. The earlier run recorded only the fulfilled count, so it cannot identify the original interleaving on its own. The deterministic reproduction below distinguishes the two outcomes and verifies persisted invariants. It supports B and C from the investigation brief. No duplicate payment, stock credit, history or notification defect was reproduced.

## Existing implementation and response contract

| Step | Existing behavior and source |
| --- | --- |
| Staff API entry | `PATCH /api/admin/shop/orders/:id/reject-payment` requires a valid staff session, validates the order ID and rejection reason, and takes the operator from the authenticated identity. [Routes](../../server/src/routes/admin/shop.routes.ts) · [Controller](../../server/src/controllers/adminShopOrder.controller.ts) |
| Business decision | `updateOrderWorkflow` matches the order ID and previously observed order state, payment state and active flag. A single update records the rejected payment, cancellation, operator, timestamp, reason, Pending restoration marker and one history entry. The published-order lookup excludes checkout drafts. [Order service](../../server/src/services/order.service.ts) |
| Stock restoration | Each order line has a deterministic `<orderId>:Restore:<line>` journal key. A conditional product revision update applies the credit and sets a durable receipt in the same product document. Acknowledgement marks the journal Applied before clearing the receipt. The order remains Pending until every line succeeds. [Order stock service](../../server/src/services/orderStock.service.ts) · [Stock movement service](../../server/src/services/stockMovement.service.ts) · [Journal model](../../server/src/models/StockMovement.model.ts) |
| Authorization during recovery | Staff may retry the rejected order or resume a pending cancellation through the staff status route. Customer cancellation filters by the authenticated owner and can only resume a pending cancellation originally recorded as `changedBy: 'customer'`. Customer and staff access tokens are separate. [Customer routes](../../server/src/routes/customer/order.routes.ts) · [Order service](../../server/src/services/order.service.ts) |
| Notifications | The request that commits the rejection can attempt the notification after the decision. The recovery branch returns before reaching notification dispatch. Notification/provider errors leave the committed state intact. [Order service](../../server/src/services/order.service.ts) · [Notification wrapper](../../server/src/notifications/afterCommit.ts) |

| State observed by the request | Response and interpretation |
| --- | --- |
| Eligible payment and winning conditional write | `200`, with the committed order and its current stock restoration status. |
| Cancelled and Rejected with restoration still Pending | `200`, with the original rejection audit and the current restoration status. Pending can remain if a stock issue needs retry. |
| Already Rejected with restoration Completed | `409 PAYMENT_ALREADY_RESOLVED`. An authenticated reload shows the completed rejection. |
| Already Verified | `409 PAYMENT_ALREADY_RESOLVED`. An authenticated reload shows the conflicting verified payment. |
| The order changes between the read and conditional write | `409 WORKFLOW_CONFLICT`. An authenticated reload is needed to see which decision committed. |
| Ineligible business state with payment still Pending Verification | `400 VALIDATION_ERROR`. For example, a completed cancellation makes a later rejection ineligible. |

The two success paths share the existing envelope and return `paymentStatus`, `stockRestorationStatus`, any restoration issue and the original `verifiedBy`, `verifiedAt` and `paymentRejectionReason`. A client can distinguish business outcomes by these fields and by reloading after a conflict. The response has no flag identifying which request performed the original write. The admin dialog reads the returned order, warns when restoration remains pending and offers a dedicated **Retry stock restoration** action through the existing status API. This supports the existing frontend without a wire change. [Admin dialog](../../src/components/admin/ShopOrderDetailDialog.tsx) · [Phase 2A recovery intent](phase-02a-payment-consistency.md) · [Phase 2B journal design](phase-02b-checkout-inventory.md)

## Tests and invariants

The ambiguous success-count assertion was replaced with a forced stale-read conflict test that checks the exact winning reason, operator and timestamp, the one added history entry, one journal record and one notification. The existing before-credit and after-credit interruption tests now also check persisted journal state, the product receipt, decision audit and notification count. The write gates pause immediately before the real MongoDB write. Failure injection uses known before-write or lost-acknowledgement boundaries. All tests use standalone MongoMemoryServer and synthetic data.

| Coverage | Evidence checked |
| --- | --- |
| Duplicate rejection from the original pending snapshot | One conditional decision commits. The stale contender returns `409 WORKFLOW_CONFLICT` and leaves no side effects. |
| Duplicate rejection during restoration, repeated 20 times per suite run | Hold the deciding request at its first stock credit, let the second request recover, then release the first. Both calls succeed with one rejection, original audit, exact stock, one Applied journal entry and one attempted notification. A later completed replay returns `409` with no new credit or notice. |
| Concurrent rejection versus customer cancellation, staff cancellation, and verification | Six deterministic tests force each side to win once. The loser gets a workflow conflict. Assertions cover the final order/payment states, operator, timestamp, reason, two total history entries, exact inventory, journal records and notification counts. Verification winning leaves inventory reserved and payment Verified. |
| Lost acknowledgement immediately after cancellation | The business decision is present with Pending restoration, untouched stock and no journal lines before retry. The retry credits once, retains the original audit and produces no duplicate notification. |
| Interruption after one line has credited and after a product write whose journal acknowledgement has not run | A two-product fixture checks the intermediate quantities and the Pending/Applied journal rows. Concurrent retries safely consume any receipt and finish both lines. |
| Overlapping API calls across multiple products and stable variants | A superadmin starts rejection and an admin recovers. Anonymous and cross-identity calls are rejected. An unrelated customer's cancellation returns 404 and the owner cannot recover a staff rejection through customer cancellation. Both valid HTTP requests return the same decision audit. Only the base product and two snapshotted variants are credited. A third variant is unchanged, three journal rows are Applied and one rejection notification is attempted. |

## Regression results

| Check | Local result |
| --- | --- |
| Focused shop payment integration suite | **PASS**. 22 passed, including 20 controlled repetitions within the overlap test. |
| Complete backend suite | **PASS**. 129 passed across 20 files, including all 120 baseline cases and nine added cases. |
| Complete frontend suite | **PASS**. 16 passed across four files. |
| Database-independent foundation | **PASS**. 18 passed across two files. |
| Portable PostgreSQL runtime | **PASS**. 17 passed across three files on the existing PostgreSQL 18.7 loopback test cluster. The cluster reported `btree_gist` and `pg_trgm`. |
| PostgreSQL search correctness | **PASS**. 2 passed on the same cluster. The existing performance artifact was preserved. |
| TypeScript | **PASS** for backend, frontend, foundation and the touched integration test. |
| Production builds | **PASS** for backend and frontend. Vite emitted Browserslist data age and chunk-size warnings. |
| Relevant lint and whitespace | **PASS** for foundation lint, the changed integration test and workspace whitespace. |

The final suite totals are **182 passed, zero failed**. The focused rerun and the complete backend rerun both passed, giving **40 controlled repetitions** of the disputed timing window across the two passing runs. The earlier focused and full attempts each reached all cases and showed three failures due to a matcher unavailable in Vitest 1.6.1. Replacing it with separate call-count and argument assertions retained both checks. No unexplained timing-dependent failure remained in the final runs.

## Scope and remaining limitations

- Changes are limited to the [shop payment integration suite](../../server/tests/integration/phase2a.orderWorkflow.test.ts), this report, the [implementation tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md) and the [PDF archive](phase-03b-01-artifacts/priyopet-pdf-review-samples.zip). The finding required a test correction and additional verification.
- Recovery is eventually consistent on standalone MongoDB. An interruption can leave a visible Pending marker until an authorized retry. Existing diagnostics remain appropriate for missing or ambiguous inventory targets.
- Notification dispatch is best effort. If the original commit succeeds but its acknowledgement is lost before dispatch, recovery finishes stock without replaying the notification. The test observes zero attempts for that failure boundary. A test-mode notification attempt does not prove provider delivery.
- PostgreSQL verification concerns the existing Phase 3B.1 foundation. SQL parity for the shop payment and stock workflow remains Phase 3B.4 work. Production databases, real notifications and payments are outside this verification.

## PDF review archive

[priyopet-pdf-review-samples.zip](phase-03b-01-artifacts/priyopet-pdf-review-samples.zip) contains only the three previously generated synthetic PDFs and their four PNG previews. Each entry was checked byte-for-byte against its existing source. The invoice has two preview pages.

`D:\YSI Bangla Website\New\priyo-pet\docs\upgrade\phase-03b-01-artifacts\priyopet-pdf-review-samples.zip`

SHA-256 `2abf36eba01dd8183db68a44a52196aa9b1f4cd988ae86abfcecde99a66f5e60`

## Readiness for Phase 3B.UI

**PASS.** Phase 3B.1.1 can close. The existing MongoDB rejection and stock recovery behavior passed deterministic verification, and the local foundation regressions passed. Phase 3B.UI can begin under its existing owner design review and approval gates.
