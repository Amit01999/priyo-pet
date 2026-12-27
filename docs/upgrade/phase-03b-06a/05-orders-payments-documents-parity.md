# Orders, payments and documents

MongoDB remains authoritative for existing staff and customer requests. In the isolated PostgreSQL path, sales detail, payments, checkout recovery and stock movements reuse the sales domain. Detail, cancellation and invoice paths validate public order IDs and return 404 for malformed, absent or out-of-scope orders. Unauthorized callers fail before record lookup. Public order snapshots carry legacy field names without persistence IDs or recovery evidence.

| Event | Expected result |
| --- | --- |
| Order submitted | Pending order and Pending Verification. Stock deduction and order publication commit together |
| Staff verifies pending claim | Approved order and Verified claim, attributed decision, history entry and notification intent commit together |
| Staff rejects pending claim | Cancelled and Rejected with attributable decision, restoration and intent, subject to qualified original stock movements |
| Customer cancels eligible pending order | Cancelled according to the Phase 2A eligibility rules, with one stock restoration |
| Staff cancels eligible paid order | Order cancelled with the verified payment and historical invoice eligibility intact. No refund is inferred |
| Duplicate status or verification attempt | Workflow conflict or existing completed restoration when retry is explicitly supported. No duplicate decision/intent/history/stock effect |
| Historical conflict | Holds and unresolvable stock evidence remain reviewable. No silent financial correction or payment approval |

Existing MongoDB workflow notifications continue their current after-commit behavior. Isolated SQL records an intent alongside the business transaction. It does not invoke SMTP or any external provider during these tests. A successful verification response makes no statement about delivery. Cross-domain bKash reference handling and review remain governed by D07/D14.

## Shop invoices

The isolated staff and customer `invoice.pdf` routes call `sales/documents.ts`, which obtains the eligible immutable order through `sales/reads.ts` and renders it with `services/pdf.service.ts`. Ownership is checked for the customer path. Eligible paid cancellations remain downloadable. Pending or rejected payment is forbidden. Internal identifiers are absent from the filename and output. Headers use `application/pdf`, an attachment filename derived from the order number and `private, no-store`.

The SQL renderer uses snapshotted account fields and renders missing historical date, email or reference as unavailable fields without substituting a current time. Document generation does not create a new invoice, rewrite the order or dispatch notifications. Samples and verification are linked from [the evidence report](09-test-and-verification-report.md). Template approval, QR audience/revocation, print acceptance, retention, fonts on the deployment image and provider-specific review stay under D10/D11/D22b.
