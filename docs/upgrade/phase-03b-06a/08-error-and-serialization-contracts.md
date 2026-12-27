# Errors, serialization and OpenAPI handoff

| HTTP | Contract |
| --- | --- |
| 400 | Validation envelope with optional per-field entries. Malformed business inputs and unsupported enum/filter values |
| 401 | Missing, wrong realm, revoked, expired or invalid credential/session |
| 403 | Authenticated caller lacks document eligibility or specific access |
| 404 | Missing or out-of-scope record. Order detail, cancellation and invoice also use 404 for malformed order public IDs |
| 409 | Capacity, stock, payment, state, revision or idempotency conflict. Preserve workflow-specific codes for the client |
| 413 / 429 | Media or request limits and rate-limit controls where configured. Test origin/headers/limits during integration |
| 500 / 502 | Generic server error or controlled failed/pending asset provider response, without SQL details, internal IDs or stack traces |

Error JSON contains `success: false`, `message`, `errorCode` and optional `errors`. Successful data bears `success: true` and `data`. Message-only routes omit `data`. Paged data contains `data`, `total`, `page`, `limit`, `totalPages` inside the envelope. Keep 24-hex public IDs at the API boundary. Handle optional null and absent fields by DTO, particularly archived/legacy dates, order decisions and stock restoration. Values use JSON booleans, ISO-8601 UTC timestamps, YYYY-MM-DD campaign dates and local Dhaka HH:mm slots. BDT is published as a JSON number and kept as integer poisha where SQL needs exact arithmetic. Binary routes have an attachment disposition plus the specific PDF/CSV/XLSX media type.

The [machine inventory](api-contracts.json) is the source for future OpenAPI operations. Use `API-NNN` as the stable operation ID. Change the inventory and actual runtime registration test together when any route is added, removed or renamed. The phase inventory records query parameters, validation, body, headers/cookies, success, errors, side effects, transport, frontend and SQL evidence. In 3B.6B/C, factor auth schemes, error and pagination schemas, then formalize field-level nullable outcomes and request/response examples from contract fixtures. Map binary formats to their individual media types. Publish a versioned specification and verify its routes, examples and runtime responses in CI for V2 §9 p6 and the handoff gate. This phase adds no exposed Swagger endpoint.
