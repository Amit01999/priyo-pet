# Prototype-to-functional comparison

Phase 3B.UI.1.1 and the Phase 3B.UI.2 handoff guided the review. The prototype's illustrated patient, financial and activity values were excluded from functional implementation. The four prototype overview references are labeled `reference-*.jpg` in the before folder. Functional screenshots use role-prefixed names.

| Functional screen | Baseline relative to prototype | Round 6 result | Remaining difference |
| --- | --- | --- | --- |
| Staff shell | Flat rail, repeated header, mobile horizontal menu | Grouped teal rail, collapse, mobile drawer, breadcrumb, search and profile controls | Some legacy admin routes retain their own shell. |
| Superadmin | Same practice-level starting screen as administrator | Administrative actions, operations requiring review and restore status | No new unrestricted security or clinical storyline. |
| Administrator | Large shortcut and count tables | Practice KPIs, actual collections trend, attention list, links to existing shop/campaign administration | Financial figures preserve their current sources. |
| Doctor and receptionist | Focused fields existed but next records were below shortcut blocks | Role-specific metrics and real queue on the landing page | Complete clinician assignment and front-desk authority remain backend-controlled. |
| Manager | Dense one-row management summary | Collections chart, distinct cash/stock indicators, direct purchasing and reporting links | Approved full profitability comparison remains open. |
| Customer | Overview tiles without recent activity | Recent owned orders, status badges and related actions | No original direct visual equivalent or access to clinic charts. |
| Client directory, registration, profiles | Functional forms and tables with sparse hierarchy | Shared labeled controls, required indicators, mobile records and broader seed data to exercise paging and search | Account linking and duplicate review retain independent approval. |
| Appointment queue, availability, booking and follow-up | Day-based functional screens omitted prototype’s richer visual schedule | Compact agenda, role-specific starting links and visible status and due-care states | Day grid and drag interactions remain open. |
| Consultation, attachments, prescription editor/history | Identity was repeated inside sections with little hierarchy | Persistent case context, prominent alert region, readable note blocks and draft/finalize warnings | Broader visit navigation protection and template/dose approval remain open. |
| Pharmacy, supplier, purchase, batch and reconciliation | Batch screen conflated label “quantity” with eligibility | Physical/available distinction, movement dialog, paginated evidence and actual low/expiring stock examples | Location-specific batch reporting and operational stock approval remain open. |
| POS, invoices, payments, returns, cash | Scalable form existed but gave no running quote and sparse policy explanations | Exact-price preview for known lines, persisted draft review, status and action explanations | Gated posting, cash and refund demonstrations use read/draft views. |
| Operational reports, product sales and commissions | Records and CSV/PDF existed without a visual trend | Persisted collections chart, readable summaries, shared export filters and accessible chart table | Historical financial policy work remains. |
| Communications, staff, settings, privacy and audit | Existing routes and approval-sensitive states in simple tables | Grouped discovery, common responsive components, audit access unchanged | External provider activation and sensitive detail access require their existing decisions. |
| Storefront, product, cart and checkout | Fixed/mixed language and static labels | Account-scoped bilingual controls, readable BDT totals and local-safe payment instructions | Existing public shell, some server messages and older admin content remain localized only in part. |
