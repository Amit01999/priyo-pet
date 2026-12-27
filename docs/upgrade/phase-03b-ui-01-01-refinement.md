# PriyoPet staff portal · Phase 3B.UI.1.1 refinement

**Local prototype verified · Business approval pending · No production changes**

[Owner guide](phase-03b-ui-01-01-artifacts/owner-review.md) · [19-page bilingual PDF](phase-03b-ui-01-01-artifacts/priyopet-ui-refinement-review.pdf) · [Complete review ZIP](phase-03b-ui-01-01-artifacts/priyopet-ui-refinement-review.zip) · [Screen inventory](phase-03b-ui-01-01-artifacts/screen-inventory.md) · [Before and after](phase-03b-ui-01-01-artifacts/before-and-after.md) · [Approval checklist](phase-03b-ui-01-01-artifacts/design-approval-checklist.md)

## Decision and scope

The refined prototype is ready for an owner walkthrough. The urgent changes put patient warnings above medication entry, keep the current invoice accessible on small displays and explain why a physical quantity may be unavailable. No medical, financial or permissions policy has been approved through this work.

Review inputs included the two owner guides, the master requirements and tracker, Phase 3A.1 and 3A.2 decisions and readiness, the earlier design report, approval checklist, saved screens and the running preview. The original Phase 3B.UI.1 package remains in its original directory. The component, fixture and live layout review was confined to the isolated demonstration. Existing production workflows were protected by the regression suites and build checks.

### Run locally

Use the repository’s existing dependencies and start the frontend from the project root if needed.

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5187 --strictPort
```

Open [the staff overview](http://127.0.0.1:5187/design-preview/admin). Use Demo to switch roles and Ctrl+K or Cmd+K to find a record. The demonstration clock is fixed at 10:30 on 23 December 2026 in Asia/Dhaka. Reload or confirm Reset demo data to clear the sample day. Only the display language is stored in `priyopet.preview.display`. Use fictional inputs and local sample photos exclusively.

## Findings and closure

PASS means the specified local behavior was observed in synthetic cases. PARTIAL indicates additional human or device review. None of these results confer production acceptance.

| Area | Original observation and diagnosis | Change and evidence | Status |
| --- | --- | --- | --- |
| Patient context | The compact prescription layout put the form before patient identity. | Identity, portrait, species, age, guardian, dated weight, visit reference and text alerts lead the editor. Wider screens retain a side panel. Smaller screens have a compact button to reopen patient details. Chromium checked vertical order and focused fields at 360 px. PDF 11–13. | PASS |
| Visit continuity | Editor-local state could disappear when moving between screens. | Notes and prescription changes stay keyed to visit while navigating. Keyboard medicine selection, a saved draft, template replacement confirmation, print preview, finalization, amendments and reading the prior version were exercised or inspected. Tests cover unchanged final versions. PDF 10–13. | PASS |
| Billing | The catalogue separated item selection from payment on phones. | A pinned summary exposes count, status, total and View invoice. The drawer links to payment, quantity, pack, removal, discount, reference and receipt controls. The two-column large-screen view remains. A short viewport releases sticky positioning and the layout follows the visual viewport. PDF 14–15, 17. | PASS |
| Inventory | Canora C already had an expired batch. The displayed physical count was valid. The missing explanation made the views appear inconsistent. | Common availability helpers drive billing, prescribing, management and inventory. The detail view shows eligibility by batch, units, thresholds, supplier, movements and adjustment reason. Tests cover mixed, expired and held lots, role visibility and an oversized adjustment. PDF 16–17. | PASS |
| Scheduling | Elapsed empty cells appeared bookable. A later visual check also caught mid-word wrapping in the current-time cell. | Day, week and list share the sample day, doctor filters and appointment states. The phone agenda separates the active queue, expandable past and free times. Jump to now, Today, a conflict, successful move, emergency form and cancelled filter were checked. New and moved times respect elapsed slots. Existing status handling was retained. PDF 8–9, 18. | PASS |
| Family account | The recent slice hid one open invoice. The original total was correct. | Full, recent and outstanding views include a count, pet breakdown, pagination and individual bills. Current, waiting, upcoming, completed and cancelled records are distinguishable. PDF 6. | PASS |
| Client and pet records | Family relationships, selection and long names were hard to scan. Example portraits repeated. | Search includes relationship context, mobile record actions and selected-only review. Local portraits are distinct where available, then initials are used. The doctor can filter and expand dated history across visits, prevention, prescriptions and lab examples. Weight and warning context are shared. PDF 7, 18. | PASS |
| Intake | Error recovery and phone actions required excessive scrolling. | Existing-family search, shared-number warning, required markers, field errors, summary, first-invalid focus, photo previews, discard confirmation on Cancel and end-of-form phone controls. Tests include two photos, a rejected file, long names and Bengali submission. PDF 5. | PASS |
| Administrator | Exceptions and headline counts needed paths back to the records. | Review the day, collections, families, pets, pending checks, waiting, stock and outstanding items. The browser followed the collections and waiting views. PDF 1. | PASS |
| Doctor | Clinical context and the next task competed for attention. | Current patient, alerts, queue, next visit, pending lab, upcoming care and direct clinical actions share the workspace. The clinical view omits management finance. PDF 2. | PASS |
| Receptionist | Intake and money tasks needed a clearer path from the queue. | Search, registration, scheduling, arrival, availability, balances, drawer and closing are grouped around the working day. PDF 3 shows the arrivals filter. | PASS |
| Manager | Quantity pairs lacked units and report periods could imply unsupported trends. | Labeled available and reorder quantities, equal-period comparisons where possible, chart units, product contribution, expiry risks, closing variance and sample commission basis. Product detail and purchase priorities checked. PDF 4, 16. | PASS |
| Shared navigation | A shortcut and its target could look current at once. | One current destination, separate group expansion, parent navigation, collapsed names, grouped search, keyboard selection, notifications and explicit planned states. Mobile drawer, search and focus return checked. PDF 18. | PASS |
| Typography and localization | Small secondary text, tight Bengali lines, control edges and long labels needed work. | Central preview tokens, readable headings, 14 px field and row text, secondary text around 13 px, Bengali line spacing, wrapping, numeric alignment and localized messages. Both locales passed the layout matrix. Clinical language still needs owner review. | PASS locally |
| Accessibility | Checked at component and browser level. | Keyboard paths, dialog containment and return, visible focus, text plus icon status, reflow, names and sampled contrast passed the checks below. Assistive technology and device checks remain. | PARTIAL |

### What was retained

- The existing React and TypeScript shell, dark teal navigation, local logo and portraits, mint accents, light canvas, Tailwind, shadcn/ui and Radix controls, Lucide icons and Recharts remain. Role switching, locale persistence, simulated dialogs, reset and a design-system page were already available.
- The earlier preview already supported sample pack conversions, discounts, partial payments, receipt and invoice previews, cash closing, appointment conflicts, JPG/PNG validation and version snapshots. The refinements build on those paths. Photos stay local with a 5 MB per-file cap. Temporary object URLs are released on removal, abandonment or reset.
- The existing Vite development entry and normal application router are unchanged. The synthetic role selector demonstrates differences in presentation. Server authorization and medical privacy require the later implementation and independent tests.

## Reconciliation examples

| Check | Expected result in the reset demonstration |
| --- | --- |
| Family CL-2401 | 23 invoices. The first five contain one ৳250 debt. PP-26-4150 for Milo and PP-26-4094 for Simba, positions one and seven, give ৳500 in total. No invoice or balance correction was necessary. |
| BDT and payment | The ৳785 subtotal less ৳25.25 gives ৳759.75. Paying ৳400.10 leaves ৳359.65. Adding the ৳350 brush gives ৳709.65 due with the same entries. Bengali digits and English digits both work. An oversized pack selection blocks saving. |
| Financial measures | The sample day shows ৳9,060 collected and ৳9,310 recognized. The model sums recorded payments for collections, discounted invoice totals less recorded refunds for revenue, and unpaid portions for outstanding. Pending checks stay separate. The 7- and 14-day charts can compare equal windows. The 30-day chart has no earlier complete sample window. |
| Physical and eligible stock | Canora C has 21 expired units and zero available. Petora A has 110 physical, 10 expired, 5 held and 95 available. Eligibility is per lot. A second valid lot keeps an item selectable. Base-unit demand is aggregated across packs. The mixed-lot example subdivides the existing physical quantity. |
| Appointment | Coco’s sample appointment cannot move to the occupied 11:00 slot. A move to 15:00 keeps the appointment identity. Vacated or cancelled entries remain inspectable. No patient is contacted. |
| Measurements | The doctor starts with Milo’s last dated sample. Entering 4.2 kg for the example consultation updates the context for that visit. The PDF includes both the prior and updated state. These are fictional observations. |

Discount allocation, example costs, fee and commission assumptions, tender rules, drawer amounts, stock thresholds and expiry boundaries remain illustrative. Data changes are simulated in memory. No dosage computation, recommendation, substitution or QR verification was activated.

## Files and reusable pieces

Paths below are relative to the repository root.

| Files | Responsibility |
| --- | --- |
| `design-preview/main.tsx`, `context.ts` in the same folder | Shared demo state, per-visit edit buffers, unload warning and viewport tracking |
| `design-preview/model.ts`, `fixtures.ts` | Shared appointment time, patient, history, invoice, navigation and batch calculations with deterministic samples |
| `design-preview/ui.tsx`, `shell.tsx`, `translations.ts`, new `refinement.css` | Patient summary, reusable controls and labels, navigation, focus and shared responsive styling with bilingual strings |
| `design-preview/clinical.tsx`, `commerce.tsx` | Consultation, prescription editing, history, POS summary and drawer, invoice controls and batch inspection |
| `design-preview/CalendarScreens.tsx`, `ClientScreens.tsx`, `dashboards.tsx` | Scheduling and agenda, families, intake, timeline and role-specific views |
| `server/tests/frontend/designRefinement.test.ts` | 13 new deterministic frontend regressions |
| `server/tests/browser/designRefinement.cjs` | Local Chromium interaction and layout runner. No package or dependency changes |
| `docs/upgrade/PRIYOPET_IMPLEMENTATION_TRACKER.md`, `docs/upgrade/phase-03b-ui-01-01-refinement.md` | Added design evidence and this report |
| `docs/upgrade/phase-03b-ui-01-01-artifacts/` | 50 full-page PNGs, 38 interaction and detail captures, two contact sheets, guide, inventory, checklist, comparison, PDF and ZIP |

## Verification record

| Workstream | Result | Boundary |
| --- | --- | --- |
| Backend | PASS · 129 | Existing isolated local MongoDB 7.0.24 suite, generated data and test providers |
| Frontend | PASS · 40 | Existing 27 plus 13 new Vitest cases. The added cases cover batches and pack demand, invoice state, elapsed and occupied times, history and visit grouping, weight, version protection, route/role separation and Bengali labels and digits |
| PostgreSQL foundation | PASS · 37 | 18 independent, 17 PostgreSQL runtime and 2 search tests on the isolated local 18.7 test instance. The test cluster was stopped afterward |
| **Automated total** | **206 passed · 0 failed** | 193 previous plus 13 new. Browser steps and viewport cases are counted separately. Existing tests were preserved |
| Types and lint | PASS | App, preview with unused-symbol checks, backend and foundation TypeScript. Scoped lint on preview and frontend regression code, Node syntax check for the browser runner |
| Production builds | PASS | Backend and frontend. Vite reported the existing browser-data and chunk-size warnings. 1,905 modules compiled |
| Preview isolation | PASS | Built asset marker scan found no preview route, fixture or display-key markers. Chromium opening the preview path against local build assets reached the normal missing-page screen. The preview checks allowed loopback GET requests and rejected APIs and external origins. No blocked requests or unhandled page errors in the successful runs |
| Chromium journeys | PASS | Verified patient order and keyboard autocomplete, navigating away and back, version comparison, partial receipts, stock/role restrictions, dashboard drill-down, search, validation, history paging, agenda, conflicting times, reflow and keyboard dialogs |
| Layout | PASS · 224/224 | 14 screens × en-BD and bn-BD × 8 sizes. The final calendar label adjustment received a further 16-case check. No detected page overflow, sampled control overflow or missing name hints. The captured subset is listed in the screen inventory |
| Delivery checks | PASS | Git diff whitespace and explicit added-file checks, relative links, matching original capture names, Bengali font embedding, PDF rendering and archive read-back. The original review remains separate |

### Browser checks and limitations

The development server must be running on loopback port 5187. With a local Playwright Core and Chromium already available, run these from the root, substituting their absolute paths. The runner needs no real account. Running without a capture flag leaves the published images untouched.

```powershell
node server/tests/browser/designRefinement.cjs "<playwright-core folder>" "<Chromium executable>"
node server/tests/browser/designRefinement.cjs "<playwright-core folder>" "<Chromium executable>" --matrix
```

The matrix covers 360×800, 390×844, 768×1024, 1024×768, 1280×800, 1366×768, 1440×900 and 1920×1080. It checks document and main width, selected controls and labels, including the current-time cell. Data regions can scroll internally. Visual inspection caught a wrapping clock label despite the initial overflow check passing. The regression now checks its text line as well. The separate workflow run includes 320×480 and an emulated 640×400 viewport at 2× device scale. The latter approximates constrained space. Actual browser zoom and physical software keyboards remain manual checks.

- **Keyboard and semantics.** Tab cycling stayed inside the tested search dialog. Escape, trigger focus restoration, keyboard medicine selection, focus on validation errors, current-page indication, focused field visibility and reduced-motion settings were checked. The name scan checks markup hints. Screen-reader output, announcements and complete accessible names need manual testing.
- **Visual samples.** Against white the main text, secondary text and teal action color measured approximately 14.15, 6.40 and 5.29 to 1 respectively. The input edge measured 3.43 to 1. Mobile primary control tokens target 44 px. Compact controls, high contrast modes, chart alternatives, all status combinations and touch ergonomics need further review. No full WCAG 2.2 AA conformance claim is made.
- **Localization.** Local Noto Sans Bengali, en-BD and bn-BD formatting, BDT, Dhaka time and native date fields were reviewed. Identifiers, sample names, product names and entered content stay intact. The operating system and browser can render their own date order, calendar and placeholder. Final clinical terminology and translation acceptance require a Bengali-speaking reviewer.
- **Reset and state.** Visit edits survive in-app navigation. Browsers may suppress an unload warning. Confirmed resets, closing the tab or reloading discard sample state, including saved examples. Registration has an explicit Cancel confirmation. There is no durable autosave, shared server record or concurrency guarantee.
- **Packaging.** Chromium used focused images and bilingual captions for 18 walkthrough pages and an approval page. All 19 pages rendered locally with embedded regular and bold Bengali fonts. An intermediate packaging helper tried to read browser storage on a blank page. Scoping the language initialization to the local preview fixed that helper. The final isolated run passed. PDF and PNGs are static design evidence.
- **Preservation.** The full earlier production workflow browser tour was outside this focused recheck. Legacy preservation evidence here is the regression suites, production builds, route isolation and scope of edits. No hosted, production or owner UAT checks were performed.

## Remaining decisions and readiness

The 73 PP, 13 AC and 12 BASE IDs and the 24 owner decision records are retained. The dashboard reference and recorded **D12** design decision remain outstanding. Collect role priorities, language corrections, screen/device feedback and a decision on PDF page 19 or the checklist. Review permissions and shared-phone handling under D02–03, stock and money under D05–07, files, language and device acceptance under D10–13, clinical alerts, qualified veterinary dosage approval and substitution under D15–17, and adjustments, closing, returns and commission under D18–21. Document QR rules remain gated by D22b. Administrator MFA under D22a is separate.

The owner can now review the refined experience. Record changes and approval before treating it as a signed design for Phase 3B.UI.2. No subsequent phase, business integration, schema change, migration, release, commit or deployment was performed.
