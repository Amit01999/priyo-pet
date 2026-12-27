# Phase 3A.2 final readiness

The documentation is ready for isolated Phase 3B.1. This review rechecked the owner V1 and V2 guides, revised Phase 3A documents, master requirements and tracker. V2 §10 p6 confirms early UI/UX approval and the final staging, training, migration and trial sequence. V1 §4 p3 and §5.1 p4 supply photo details and pet-name search. V1 §5.6 p5 and §8 p7 retain purchase signals, product sales and profitability reporting. V2 §1 p1 and §7 p5 call for role-specific and refreshed management reporting. The guide's one-second search and two-minute intake are source requirements. The measurement protocols and dashboard latency figures are engineering proposals pending owner confirmation.

## Findings and corrections

PASS means the documentation or boundary is clear. PARTIAL indicates a later decision or verification is still open. It neither changes requirement status nor blocks isolated Phase 3B.1.

| Review area | Status | Already adequate, confirmed omission, or correction |
| --- | --- | --- |
| UI/UX approval and design system | PARTIAL | Existing stack, branding and route preservation were established. The early owner approval milestone and review artifacts were implicit. Added role navigation, workflows, public/customer preservation, shared interactions and bilingual responsive approval. The dashboard reference and visual sign-off remain pending. |
| Bilingual foundation | PASS | Existing Bengali PDF samples, English clinical terminology and Dhaka/BDT were retained. Added early PP-02 locale/resource, preference, error, template and responsive foundations before CRM screens. |
| Pet photos and medical files | PARTIAL | Private assets and the V1 five-megabyte photo requirement existed. Explicitly retained multiple JPG/JPEG/PNG files, captions/dates, backend validation, signed access and safe replacement/cleanup. Separate medical document configurations and limits still need D10 approval. |
| Search and intake performance | PARTIAL | 10,000+ clients, pg_trgm and timing targets were present. Aligned PP-15 and AC-01/02 across client name, phone and pet name, bilingual fixtures and Bangladesh phone normalization. Added complete timing boundaries, query-plan evidence and hosted/owner checks. The approved D13 environment and results are pending. |
| Product sales and profitability | PARTIAL | Date-filtered reports, lot costs and velocity were present. Made product/SKU measures explicit, including discounts, approved adjustments, returns, net, COGS and profit. Preserved CSV/PDF, role controls and separate payment/refund history. D05/D06/D12 accounting and reporting policies still need confirmation. |
| Dashboard and operational refresh | PARTIAL | Role projections existed with no measurable freshness or transport choice. Emphasized invalidation and scoped polling, bounded fallbacks, and proposed per-view p95 targets. D12/D13 approval of targets and measured cross-user proof remain pending. |
| Administrator MFA and QR | PASS | Kept both under D22 and separated subgates. D22a prototypes enrollment/recovery in 3B.2 and requires administrator/superadmin enforcement in Phase 4. D22b separately governs prescription and invoice QR, possible consent-form applicability, privacy and revocation. |
| Migration and production authority | PASS | Original single-writer and rollback rules were kept. Separated isolated infrastructure, schema implementation, synthetic rehearsal, authorized staging, production migration and cutover. Phase 3C delivers readiness and evidence, with production MongoDB authority unchanged until explicit cutover. |
| Operational integrity | PASS | Kept dispatch-time consent and STOP, immutable conversion and commission versions, checkout and stock recovery, medicine disposition, minimal QR, veterinarian-approved dosage, and separate financial recognition, payments and refunds. Made log redaction, restricted before/after audit access and DB/private-object restore consistency explicit in the relevant sections. |
| Requirement and tracker consistency | PASS | All 86 requirement/acceptance IDs align across comparison, master, tracker and roadmap references. All 12 baseline preservation IDs, 24 parent decisions and D22a/D22b subgates remain. Future scope and runtime statuses are unchanged. |
| Next-stage readiness | PASS | No known technical implementation blocker for isolated Phase 3B.1. The selected version, extension and linked PDF toolchain still need the planned isolated proofs. |
| Documentation-only scope | PASS | Phase 3A.2 refined documentation. Earlier historical documents were retained. No application, tests, dependencies, database or production environment was changed or run. |

## Phase 3B.1 recommendation

- Establish the isolated PostgreSQL/Drizzle/pg foundation, baseline CI, role-limited test database and fixture-only transaction proof. Validate pg_trgm on representative multilingual data and show the doctor-slot concurrency proof without touching production.
- In development week one, produce synthetic Bengali/English invoice and prescription PDF samples with font shaping and embedding verified. Keep existing application PDFs and user-facing behavior stable.
- Run the dedicated UI/UX and localization milestone alongside foundation work in the early weeks. Build the role/navigation map, workflow wireframes, reusable UI patterns and device/locale test checklist. Present them for versioned owner approval and record the dashboard reference as pending. Prepare locale resource/error and formatting contracts early, with account preference persistence in the identity adapter as it comes online.
- Record local benchmark methodology and outcomes as synthetic evidence. Schedule hosted/staging measurement only when the environment, dataset and test conditions are approved. Do not require the completed owner visual or later accounting/clinical decisions to start isolated proof.

## Gates before subsequent phases

| Phase or boundary | Requirements or decisions to settle |
| --- | --- |
| 3B.2 | Isolated infrastructure/transaction proof. Compatibility for realms and locale preferences. D22a factor, existing admin/superadmin enrollment and verified recovery prototype. |
| 3B.3–3B.6 | Compatible IDs, hashes, route/auth/cache contracts, catalogue/cart/quote/stock authority, campaign/assets, old recovery and contract controls. Use isolated data. |
| 3C | Readiness package from synthetic rehearsal, backup/restore, source/target parity, unresolved checkout and stock recovery disposition and rollback. D08/D14/D23 govern any approved staging scope and evidence. |
| 4 | Role and sensitive audit scopes, verified recovery and active D22a enforcement before relevant staff release. Early UX/localization foundation precedes broad UI. |
| 5 | D03 shared phone/duplicate policy, D10 photo/storage policy and D13 intake/search benchmark. Approved clinic workspaces and alerts under D12/D15. |
| 6A–6C | Signed clinic scope and conflict tests, individual medical file policies, consent wording and broadcast privacy. D22b only for any authorized consent QR. Communication remains consent-gated. |
| 7 | Clinician-approved preventive schedules and due dates, approved attribution and 7/1-day reminder semantics. |
| 8A–8B | D05/D17/D20 generic search/units, verified FEFO/lot history, authorized return disposition and live stock protection. |
| 9A | D16/D17 qualified veterinary rule and substitution sign-off, Bengali document proof and approved prescription QR under D22b. |
| 9B–9D | D06/D07 payment/reference and exact recognition policy, invoice QR under D22b, return/refund/disposition approvals and cash closing/recovery policies under D18–D20. |
| 10 | D09 approved consent/provider routes, fallback budgets, content and sandbox evidence, with actual dispatch checks. |
| 11A–11B | D12 visual/dashboard reference and freshness approval, D02 finance role access, D05/D06 reporting definitions, D13 test conditions and D21 commission policy. |
| 12A–12C | Authorized backup/security/restore evidence, staging/training and signed two-week UAT, owner handover. Production data migration and production cutover each require a separate approved decision and recovery plan. |

The [requirements](PRIYOPET_MASTER_REQUIREMENTS.md), [tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md), [roadmap](phase-03a-v2/08-implementation-roadmap.md) and [decision register](phase-03a-v2/09-owner-decisions.md) retain the detailed evidence and ownership. Phase 3B.1 has not started.
