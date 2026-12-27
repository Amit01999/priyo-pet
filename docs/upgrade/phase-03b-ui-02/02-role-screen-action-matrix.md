# Staff roles, screens and actions

All permissions below are proposed. Each review begins with a separate synthetic role in the preview. V2 §2 p1 defines core staff permissions. The [owner register](../phase-03a-v2/09-owner-decisions.md) controls decisions about assignment, access to medical fields, elevated roles and approval. The existing administrator, superadmin and customer authorization rules remain the baseline.

| Role | Screen and proposed actions | Fields and actions to restrict | Local evidence | Before production |
| --- | --- | --- | --- | --- |
| Administrator | Practice overview, day queue, client/pet totals, pending checks, recent payments, recorded collections, low/expiry stock, amounts due, staff activity and permitted record drill-down | No audit editing/deletion. Avoid clinical note, prescription write and file access by default. Operational metrics require distinct scopes. | Admin overview, collections and waiting drill-down. Staff activity and stock/payment examples use fixtures. User, roles and system navigation show planned states. | PP-08/09/42/46 and D02/D10/D22a. Define staff edit, audit/export, verified payment and backup permissions explicitly. |
| Doctor | Own schedule and available visits, patient context, medical history, alerts, notes, lab placeholders, preventive care, prescription draft, version and print | Deny purchase cost, price changes, payment and management views. Clinical mutations scoped to the allowed visit. | B/C/G and baseline checks. Opening a stale visit shows availability warning and never loads the next patient. | D02/D04/D10/D15–17/D22b. Individual staff identity, visit assignment, audited re-open/complete and private access policy. |
| Receptionist | Directory and duplicate warning, register patient, calendar, arrival, reschedule, doctor availability, patient invoices, payments and receipt, return intake and cash closing | Medical indicator only. No diagnosis/version changes, lab content, purchase cost, profit, commissions, staff admin or financial reporting. | A/B/D/G and existing denied cost/clinical paths. Closing and returns are sample controls. | PP-06 and AC-09. Define approval limits, payment operator scope, return authorizers and closing corrections under D02/D07/D18–20. |
| Manager | Operations reports, collections vs recognition, outstanding, period change, product sales/profit, purchase priority, batch alerts, supplier and cost, eligible adjustment, commission and closing variance | Separate report and inventory capability. Server must enforce coverage and caps. No staff creation, global settings changes or audit deletion. | E/F and baseline inventory/schedule/financial drill-down. Reports and supplier editing remain later stages. | D02/D05–07/D12/D18–21. Approve definitions, scope, authorized recipients, export and monitoring targets. |

| Action | Administrator | Doctor | Receptionist | Manager |
| --- | --- | --- | --- | --- |
| Search clients/pets and basic schedule | Yes | Patient/own schedule | Yes | Read-only proposed |
| Create client/pet or clinic appointment | Demo yes; policy pending | No | Yes | No |
| Arrival, reschedule, cancel | Demo yes; policy pending | Assigned consult only | Yes on eligible status | Read-only |
| Full clinical alert and medical history | Confirm scope | Authorized visit context | Restricted indicator | Confirm scope; restricted indicator locally |
| Attach lab/consent, write diagnosis or Rx | Confirm protected scope | Eligible clinical work | No | No |
| View patient invoice/outstanding | Yes, permitted scope | No | Yes, patient scope | Yes, reporting scope |
| POS, simulated receipt and closing entry | Demo yes; policy pending | No | Yes | Reports only |
| Review selling stock | Yes | Medicine availability in Rx | Sellable stock only | Yes |
| View cost/supplier and stock adjustment | Yes, explicit permission | No | No | Approval and bounds required |
| Profit, revenue and commission | Authorized reports | No | No | Authorized reports |
| User administration, audit, settings | Proposed qualified admin | No | No | No |
| Communications | Planned privileged actions | View in context pending | Approved reception scope, planned | Digest/reporting pending |

Direct route, list, aggregate, field, mutation, attachment and download tests are required for the production role matrix. Revoking a scope must remove the data from in-flight results, browser caches and restored sessions. The local role selector is for demonstrating these differences. [Role security and privacy](../phase-03a-v2/06-roles-security-and-privacy.md) · [Production handoff](08-production-ui-handoff.md)
