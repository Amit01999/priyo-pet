# Financial and inventory fixture reconciliation

The workflow suite used the actual API and independent expected totals. Test-only switches allowed posting and clinical approvals inside the isolated worker. The fixture never used a provider or real payment reference.

| Scenario | Independent expected result | Verified application result |
| --- | --- | --- |
| Mixed invoice and discounts | Service 100 BDT plus six units × 20 BDT = 220 BDT, less 10 BDT service discount = 210 BDT | Draft and issued values matched. Stale discount and issuance revisions failed. Concurrent issue returned the same invoice number. |
| FEFO and quarantine | Earlier eligible lot 4, later lot 10, expired lot 12. Six units consume 4 then 2. | Final balances 0, 8 and 12. The expired lot could not be released. Purchase and issue replay did not create new movements. |
| Partial receipt and scope | Collect 80 BDT, leaving 130 BDT. Second payment clears the balance. | Manager and issuing receptionist saw the open 130 BDT, a separate cashier did not. Duplicate receipt replay returned the original and overpayment failed. |
| Cash close | Opening 50 BDT plus 210 BDT received equals 260 BDT. Separate refund drawer opening 20 BDT less 10 BDT refund equals 10 BDT. | Both calculations matched. An already closed drawer rejected a second close. |
| Lot return and refund | One of four original units returned. Settled refund 10 BDT with independent authorization; original invoice stays at 210 BDT. | Excess quantity, self-authorization and duplicate settlement were rejected. The report kept the receipt and refund separate. Six units generated 120 BDT gross, 42 BDT COGS, 78 BDT gross margin and 110 BDT sales after the allocation. |
| Commission | 10% × 90 BDT service net = 9 BDT, one clinician visit. | Commission output showed 9 BDT and one visit, with receptionist access denied. The test percentage is synthetic. |
| Linked shop stock | Sale before SKU link has no lot evidence. Linked sale uses one exact later-lot unit at 7 BDT; original 8 available becomes 7. | Missing evidence was visible, exact allocation matched and mixed historical COGS stayed unknown. A 5 BDT credit posted separately from the verified 40 BDT sales, with 35 BDT displayed after adjustments. |

The shop compatibility suite also covered catalogue and cart parity, quote invalidation, checkout replay, cancellation, payment verification and historical invoice access. Cross-channel re-entry, reversal of a posted credit or refund, post-close cash corrections and recognition of old missing-cost records still require the approved policy and further implementation. See the [blocking decisions](release-blockers.md).
