# PriyoPet Phase 3B.6A

This phase inventories the 69 registered Express operations and compares each through representative HTTP requests against the operational MongoDB app and an isolated PostgreSQL adapter. The 69 operations include 68 business operations and the explicit health probe. This matches the Phase 3B.1 route count.

MongoDB is authoritative for the operational Express and React application. The PostgreSQL router is a test fixture and uses synthetic data. The isolated matrix records 27 matched contracts, 21 intentional differences and 21 partial contracts. All 69 have direct local HTTP evidence. The staff recovery endpoint has a paired missing-record comparison and SQL hold-path evidence. Coverage applies to the tested scenario on each route.

## Compatibility work completed

| Change | Runtime boundary | Evidence |
| --- | --- | --- |
| Keyless checkout recovery | An owned imported hold returns a controlled conflict. An empty keyless lookup returns 404 | phase6a.http |
| Cart hold indicator | The existing `hasPendingCheckout` field reflects the owner's imported hold | phase6a.http |
| Staff checkout recovery | A minimal discriminated held result replaces a fabricated order. Recovery leaves imported evidence untouched | phase6a.http, sales.legacy |
| Order public IDs | Malformed, missing and out-of-scope order lookups have consistent not-found handling | phase6a.http |
| Shop invoice PDF transport | Eligible owners and staff can download a shared-format PDF from isolated SQL snapshots | phase6a.http, visual samples |
| Versioned image edits | Isolated edits require a current catalogue revision to replace or reorder images | phase6a.http, campaign5.assets |
| Campaign configuration allowlist | The legacy route accepts only its four configured fields | phase6a.http, campaign5.parity |
| Campaign replay header | Optional isolated header replays an identical scoped booking and rejects altered content | phase6a.http, campaign5.booking |
| Asset multipart and cleanup | Existing upload field, public response shape and scoped cleanup; provider failures remain retryable | phase6a.http, campaign5.assets |
| Shared invoice layout | Wrapped payment references and emails remain readable with the existing invoice styling. The unit discount is visible against the snapshotted regular price | Both fixture engines and rendered PDF samples |

The first nine entries are isolated adapter compatibility changes. The last item is a shared formatter correction found during visual inspection. These entries are tracked by behavior rather than counted again for each affected route.

Owner V2 §9 p6 sets the OpenAPI and handover requirement. V2 §8 p6 anchors the early bilingual PDF proof. V1 §10 p9 supplies the privacy constraints retained in the revised requirements. See the [master requirements](../PRIYOPET_MASTER_REQUIREMENTS.md) and the [owner decision register](../phase-03a-v2/09-owner-decisions.md).

## Documentation

1. [API endpoint inventory](01-api-endpoint-inventory.md) and [machine-readable inventory](api-contracts.json)
2. [Contract parity matrix](02-contract-parity-matrix.md)
3. [Authentication and session parity](03-authentication-and-session-parity.md)
4. [Commerce and checkout parity](04-commerce-and-checkout-parity.md)
5. [Orders, payments and documents](05-orders-payments-documents-parity.md)
6. [Campaign and asset parity](06-campaign-and-asset-parity.md)
7. [Frontend consumer mapping](07-frontend-consumer-mapping.md)
8. [Errors, serialization and OpenAPI handoff](08-error-and-serialization-contracts.md)
9. [Test and verification report](09-test-and-verification-report.md) and [synthetic artifacts](artifacts/README.md)
10. [Phase 3B.6B readiness](10-phase-03b-06b-readiness.md)

The [18-item closure matrix](../phase-03b-06-parity-backlog.md#phase-3b6a-closure-matrix) and [implementation tracker](../PRIYOPET_IMPLEMENTATION_TRACKER.md#phase-3b6a-verification) retain the earlier evidence and owner decisions. Ready for separately scoped 3B.6B integration on isolated fixtures. Hosted routes, PostgreSQL-backed React acceptance, owner approval and production cutover remain pending.
