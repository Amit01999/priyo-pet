# PriyoPet · Staff portal design system and prototype

**Phase 3B.UI.1 · Proposed design · Local demonstration verified · Owner approval pending**

[Owner walkthrough](phase-03b-ui-01-artifacts/owner-review.md) · [15-page review PDF](phase-03b-ui-01-artifacts/priyopet-ui-design-review.pdf) · [Screen inventory](phase-03b-ui-01-artifacts/screen-inventory.md) · [Approval checklist](phase-03b-ui-01-artifacts/design-approval-checklist.md) · [Review ZIP](phase-03b-ui-01-artifacts/priyopet-ui-design-review.zip)

## Run the interactive preview

From the repository root in Windows PowerShell with the project's existing frontend dependencies available, run

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5187 --strictPort
```

Open [the administrator dashboard](http://127.0.0.1:5187/design-preview/admin) or [the component showcase](http://127.0.0.1:5187/design-preview/design-system). The base [preview address](http://127.0.0.1:5187/design-preview) starts in the administrator view. Use the **Demo** menu to change roles, **বাংলা / EN** for language and **Ctrl+K** or **Cmd+K** for search. The profile menu offers **Reset demo data** with confirmation. Refreshing the tab recreates the day and selects a role appropriate to the URL. The language choice survives. Stop Vite with Ctrl+C.

No login, API server, database, mail service or payment service is needed for the preview. Keep the server on loopback. Use invented names, sample photos and dummy references only. All demonstration roles are intentionally selectable by anyone with access to this development server.

## Design rationale

The existing public brand has a distinctive red and yellow crest. The prior synthetic clinical documents give teal and mint a second recognizable role. The preview retains the crest from `public/logo1.png` on a white tile, uses a deep teal navigation rail and reserves stronger colors for actions and exceptions. This keeps the customer site familiar and gives the staff a calmer working surface. One primary action, a compact header and aligned amounts take precedence over banners and decorative graphics.

The four openings solve different problems. The administrator sees exceptions beside a trend, the doctor sees the current patient and warnings beside the queue, reception starts with lookup and check-in, and management sees a period comparison and buying priorities. Financial summaries distinguish collected amounts, balances, refunds and revenue. A warning includes a symbol and words so an allergy is recognizable even without its color.

The design follows the V2 staff responsibilities and early design review milestone in §10 p6, alongside compatible V1 intake, bilingual, photo and document requirements. The [master register](PRIYOPET_MASTER_REQUIREMENTS.md), [tracker](PRIYOPET_IMPLEMENTATION_TRACKER.md) and [decisions](phase-03a-v2/09-owner-decisions.md) remain the requirements record. The owner's separate visual reference is pending. The samples under [Phase 3B.1](phase-03b-01-artifacts/) were reviewed and left intact.

## Design tokens

The dedicated development document imports [portal.css](../../design-preview/portal.css) and [responsive.css](../../design-preview/responsive.css). Root variables and Tailwind base/utilities apply only in this document. Overlay classes also cover Radix portals. Keep these rules out of the existing site's global stylesheet. This is a light theme. A future theme should override the surface, text, state and focus tokens together and recheck contrast, charts and local color overrides.

| Semantic group | CSS custom properties and values |
| --- | --- |
| Primary action | `--brand #08796e`, `--hover #06665e`, `--pressed #07544f` |
| Secondary and emphasis | `--secondary #153d41`, `--accent #e8a03d` |
| Page and surfaces | `--canvas #f4f7f9`, `--surface #fff`, `--raised #fff`, `--subtle #f5f8f9` |
| Navigation | `--rail #0f3538`, `--rail-active #176157` |
| Text | `--ink #162e39`, `--copy #354f5c`, `--muted #596f7b` |
| Controls and rules | `--edge #dce5e8`, `--rule #e8eef0`, `--input #fff`, `--disabled #e8eef0`, `--ring #118378` |
| Feedback | `--success #087260`, `--warning #905200`, `--danger #b62238`, `--critical #a41e32`, `--info #215fa9` |
| Domain aliases | `--paid` uses success, `--scheduled` uses info and `--low-stock` uses warning. Badge and warning components supply the state name and a matching treatment. |

**Type.** Segoe UI Variable Text, Segoe UI and Arial use local system faces. The local regular and bold Noto Sans Bengali files used for the print experiments are mapped to PetBangla for Bengali characters and joiners. Base text is 14px with 1.5 line height, Bengali uses 1.68 and relaxed heading spacing. Headings scale from 24–31px, sections use 17px and smaller titles 14px. Financial figures use tabular numerals and 24–32px on large screens. Compact tables use 12px headings and roughly 13–13.5px content. Labels and helper copy use intermediate weights and sizes around 12.5–13.5px. Long Bengali labels can wrap. English medicine names, record IDs and clinical terms remain identifiable.

**Geometry.** The 4px base guides spacing, with optical adjustments for text and dense rows. Default page padding scales from 20–36px. Typical inset/gap pairs are 21/18px, 18/16px on laptops and 16/14px on phones. Controls use 7px corners and panels 12px. A low double shadow separates panels, a larger shadow lifts menus and drawers. Desktop rail 231px, laptop 214px, compact 72px. Header 70/65/60px. Base controls 39px, phone controls 42px, table density token 58px, icons 18px, dialog up to 570px and drawer up to 460px. Transitions use 150ms with a reduced-motion override.

| Width | Behavior |
| --- | --- |
| Above 1450px | Persistent rail, wide content and two-column detail panels |
| 1450px and below | Reduce gaps, rail and chart height to keep tasks near the top at 1366 × 768 |
| 1320px and below | Compact profile and table padding |
| 1150px and below | Menu opens in a drawer and content takes the available width |
| 960px and below | Stack primary panels and wrap week columns |
| 760px and below | Condense search, increase form control height, reflow records into labeled rows and simplify schedule layout |
| 540px and below | Narrow form, calendar, toolbar and metric layouts |

## Implementation and boundaries

| Source | Responsibility |
| --- | --- |
| [vite.config.ts](../../vite.config.ts) | Vite serve-only HTML substitution in development for the exact preview prefix and descendants. Vite processes the dedicated module entry on direct navigation. No change to the production router, public HTML or normal navigation. |
| [main.tsx](../../design-preview/main.tsx), [context.ts](../../design-preview/context.ts) | Separate React root, BrowserRouter under `/design-preview`, role selection, session-local view state, selected visit, lookup helpers, toast and overlay lifecycle. No import of the application root, auth providers, production query client or API clients. |
| [model.ts](../../design-preview/model.ts), [fixtures.ts](../../design-preview/fixtures.ts), [patients.png](../../design-preview/patients.png) | Types and pure calculations, repeatable fixtures and a local sprite of generated pet portraits. No third-party photo or font fetch. |
| [shell.tsx](../../design-preview/shell.tsx), [ui.tsx](../../design-preview/ui.tsx) | Grouped rail, mobile menu, page frame, role and profile menus, command search, fields, panels, patient summaries, warnings, status, tables, pager, empty states, confirmations, dialogs and drawers. |
| [showcase.tsx](../../design-preview/showcase.tsx) | Interactive component reference. Try a one-character name, a date range, multi-select, radio, checkbox and switch, a loading action, sorting, paging and empty/error/retry modes. Keyboard focus, menus, toasts and a destructive confirmation are exercisable. |
| [dashboards.tsx](../../design-preview/dashboards.tsx), [ClientScreens.tsx](../../design-preview/ClientScreens.tsx) | Four workspaces, charts, operational details, searchable client and pet directories, registration and linked profiles. |
| [CalendarScreens.tsx](../../design-preview/CalendarScreens.tsx), [clinical.tsx](../../design-preview/clinical.tsx) | Day/week/list schedule, visit drawer, emergency review, notes, non-actionable prescription editor, versions, consent and paper previews. |
| [commerce.tsx](../../design-preview/commerce.tsx) | POS, invoice and receipt views, return intake, cash closing, inventory filters, stock details and simulated quantity changes. |
| [language.ts](../../design-preview/language.ts), [translations.ts](../../design-preview/translations.ts) | Language switch and Bengali resource map keyed by English phrases. Display helpers use the existing pure [Phase 3B.1 contract](../../server/src/localization/display.ts) for supported locales, dates and BDT. |
| [tsconfig.json](../../design-preview/tsconfig.json), [designPreview.test.ts](../../server/tests/frontend/designPreview.test.ts) | Independent preview type check and 11 new tests in the existing frontend suite. |

The shared component layer customizes existing shadcn Button and Switch components. Radix supplies dialog, menu and tooltip behavior. Lucide supplies icons. Recharts renders trends, volume and weight. Native controls handle dates, multiple selection and local files. The showcase and workflows use the same components. Reuse the presentation structure and semantics after review. Components that currently read preview context need explicit view models and approved permission-aware data sources before reuse in the application.

### Navigation and routes

Overview contains the role dashboard and today's schedule. Clients and pets groups the directories and registration. Clinic combines the calendar, list, consultation and planned medical and laboratory areas. Preventive care groups vaccines, deworming, checkups and due lists. Prescriptions groups the editor, templates and consent. Billing and POS groups invoices, payments, returns and closing. Pharmacy groups catalogue, suppliers, purchases, batches, adjustments and expiry. Online shop, campaigns, communication, reports and administration expose their proposed hierarchy only to the relevant demo personas. Standalone destinations without screens are marked **Planned** and rendered as text. Several tasks can already be tried in drawers without separate destination pages.

| Local path after `/design-preview` | Demonstrated role and purpose |
| --- | --- |
| `/admin` | Administrator reviews today, pending shop payments, earnings, staff activity and inventory exceptions. |
| `/doctor` | Doctor reviews the assigned queue, next visit, warnings, lab reminder and preventive care. No management income or costs. |
| `/reception` | Receptionist looks up families, checks in patients, reviews availability and handles the sample drawer, return intake and rescheduling. No purchase cost, commission or profit. |
| `/manager` | Manager compares 7/14/30-day trends, top ten, margins, buying priorities, expired items, visit counts, sample commissions and drawer differences. No administration settings. |
| `/clients`, `/pets`, `/clients/:id`, `/pets/:id` | Shared directory and profile shells. Doctor sees medical details. Other profiles show a limited history and warning indicator. Financial sections are hidden from the doctor. |
| `/clients/new`, `/billing` | Reception and administrator. Optional `?client=CL-2401` preselects an existing family at intake. |
| `/appointments` | Calendar for all roles. Booking actions for reception and administrator. Doctor view is scoped to the example doctor. |
| `/consultation`, `/prescriptions` | Doctor. Optional trailing appointment ID selects an eligible visit. A stale or other-doctor ID opens the calendar to prevent a patient mix-up. |
| `/inventory` | Administrator and manager can view costs and try adjustments. Reception sees sale and availability information. |
| `/design-system` | Component demonstrations across roles. Financial charts only for administrator and manager. |

Direct preview links seed a persona for demonstration. In-session route selection falls back to the selected role for a disallowed view. This is presentation filtering. All fixtures are in the local browser and there is no authorization guarantee for them.

| Existing routes in [src/App.tsx](../../src/App.tsx) | Future integration constraint |
| --- | --- |
| `/`, `/campaigns/:slug` | Retain the website, clinic contact and vaccination flow. No new public appointment portal. |
| `/shop`, `/shop/:slug`, `/cart`, `/checkout`, `/order-confirmation/:id` | Preserve catalogue, customer guards, checkout, payment and order contracts. A future staff POS requires its own authorized operations. |
| `/account/login`, `/account/register`, `/account`, `/account/cart`, `/account/orders`, `/account/orders/:id`, `/account/profile` | Preserve customer sessions, ownership and private cache boundaries. Any future pet linkage needs reviewed identity and access. |
| `/admin/login`, `/admin` → `/admin/shop-dashboard`, `/admin/dashboard`, `/admin/appointments`, `/admin/slots` | Retain existing staff authentication and campaign scope. Future shop and campaign menus can link to these guarded areas. |
| `/admin/products`, `/admin/categories`, `/admin/shop-orders`, `/admin/customers`, `/admin/shop-settings` | Retain current operational screens, revision checks, order history, identifiers and permissions. New staff routes need separate review. |

## How the example day works

- **Seed and lifetime.** A fixed 23 December 2026 at 10:30 Dhaka anchors 16 families, 18 pets, three example doctors, current and past visits, 30 days of bills, three service items, 16 stock items, pending online orders and sample closings. The fixed clock makes comparisons repeatable. The historical series, prior closings, sample activity, reminder history, care dates, laboratory references and sample commission rate illustrate placement. They are independent of the live business. The movement list starts with a stock snapshot and adds local movements. It does not reconstruct historical inventory.
- **Lookup and intake.** The command dialog groups clients, pets, upcoming appointments and, when visible, invoices and products. Directory lookup covers name, pet, ID, Bangladeshi local/international phone forms and Bengali digits. Species, name ordering, selection, contextual actions and paging work locally. New-family and existing-family forms share patient fields, communication consent and alerts. Duplicate phone is a warning. There is no automatic identity merge. Local JPG/JPEG and PNG previews check MIME, a nonzero size up to 5 × 1024² bytes per image and browser decoding. Captions and dates accompany multiple photos. Invalid batches, removed photos, abandoned drafts and reset release their temporary URLs. Future private storage still requires server validation.
- **Visits.** Family links open the correct pets, visits, sample communications and balances. A doctor can see the weight graph and clinical timeline. Booking checks the same pet or doctor in occupied slots, breaks and sample unavailability. Rescheduling and check-in update the calendar and queue. Scheduled, arrived, in progress, completed, cancelled and no-show are distinct. Cancellation requires confirmation. Emergency review lists affected visits for individual changes. There is no dispatch. These time slots are illustrative.
- **Clinical demonstration.** Save notes, capture a sample filename, mark preventive activities, see an unsigned consent layout, open a template, search by product or generic, save a draft, confirm a version and inspect the paper preview. The editor models a single fictional medication at a time. Completion changes the queue. No dose calculation, veterinary advice, file transfer, signing, QR verification or real document issuance occurs.
- **Cash and stock.** Mixed lines use integer poisha. Units are aggregated across repeated SKUs before checking stock. One sample medicine box represents ten strips or 100 base units. Bills support a discount, partial payment, cash, bKash, Nagad and card examples, duplicate reference checks, printable-layout previews and confirmation. A saved bill changes the profile, summaries and available base stock in the tab. Reception can submit a one-unit return for review. Repeated intake for the same invoice and SKU is blocked. Intake changes neither stock nor refunds. A simulated closing shows the count difference and prevents additional cash collection. A manager or administrator can inspect a batch, receive stock or try an adjustment. The preview blocks expired stock, invalid quantities and negative results. Each stock item has a single sample lot.
- **Amounts.** Gross collections are the sum of recorded sample payments. Outstanding equals discounted totals less collections. The example recognizes invoice totals less recorded refunds, including unpaid portions. The seeded refund belongs to one product. Discounts split proportionally between service and product, with cumulative rounding across SKUs so allocated poisha reconcile. Illustrated product profit subtracts the example cost of net units. Commission is an illustrative 10% of matched service fees for completed visits using patient and day. Pending shop references have no recognized collection. The opening drawer, fees, commissions, pack factors, refund attribution, expiry boundary and recognition method are examples pending approval.
- **Localization.** Only `priyopet.preview.display` is persisted, in origin-local storage. The page language follows `en-BD` or `bn-BD`. Interface labels, warnings, errors and feedback use the resource map. Unmapped terms fall back to the source string. Dates and BDT use the foundation helpers, times use Dhaka clock labels and numerals adapt to locale. Browser-native date/file controls can retain operating system wording. Fixture names, free text, medicine names and identifiers may remain in their original script. There is no production preference change or cross-tab data synchronization.

## Verification record

All evidence below is local. Suites are counted once, even where a check was repeated after refinement.

| Check | Result | Scope |
| --- | --- | --- |
| Backend regression | PASS · 129 | Existing server Vitest suite, isolated local MongoDB 7.0.24, generated records and test providers |
| Frontend | PASS · 27 | 16 existing and 11 new. Route permissions, exact translated display, phone search, linked data/reset, slot conflicts, stale visit links, photo boundaries, mixed invoice and duplicate SKU quantities, expiry and unit factors, rounding and reconciled financial summaries |
| Foundation | PASS · 37 | 18 database-independent, 17 PostgreSQL runtime and 2 search correctness tests on the local portable 18.7 instance. No hosted connection or business migration |
| **Total** | **193 passed · 0 failed** | All 182 previous checks retained |
| TypeScript | PASS | Frontend app, separate preview project including unused symbols, server and foundation |
| Production builds | PASS | Existing Vite and backend builds. Vite reported the existing browser-data and chunk-size warnings. Preview-specific markers were absent from the built files. |
| Lint and whitespace | PASS | Changed preview code, Vite config, new test under the server lint config, Git diff and new-file whitespace checks |
| Local Chromium | PASS | Interactive preview, application smoke journeys, production fallback, bilingual layout sweep, synthetic files and arithmetic |
| Accessibility | PARTIAL | Selected keyboard, focus, feedback and contrast checks only. No formal WCAG 2.2 AA certification. |
| Approval and deployment | UNVERIFIED | No hosted, live financial, medical, hardware, owner timing or UAT evidence |

### Browser and design review

The Playwright check used Chromium on Windows, a loopback Vite server and a request filter permitting local GETs while blocking API and external requests. No attempted API or external requests or uncaught page errors were recorded in the successful preview runs. Initial cold startup exceeded the first navigation timeout. The longer startup allowance passed. The interactive checks used temporary local runners. The Vitest suite linked above remains in the workspace.

| Viewports in CSS pixels | English | বাংলা | Review focus |
| --- | ---: | ---: | --- |
| 1920 × 1080 | 14 | 14 | Dashboard proportions, chart labels, calendar and POS |
| 1440 × 900, 1366 × 768, 1280 × 800 | 42 | 42 | Visible actions, alert hierarchy, directory, table density, bilingual forms |
| 1024 × 768, 768 × 1024 | 28 | 28 | Drawer navigation, stacked panels, day view and records |
| 390 × 844, 360 × 800 | 28 | 28 | Reflowed tables, compact tools, field labels and mobile navigation |

All **224** screen, viewport and language combinations passed the document and main width checks and the sampled control-width check. The latter allowed a 3px scroll-width tolerance. This covers the opening states, with separate interaction checks for overlays. The [English](phase-03b-ui-01-artifacts/contact-sheet-en.png) and [Bengali](phase-03b-ui-01-artifacts/contact-sheet-bn.png) sheets show all fourteen opening views. The package contains 50 full-page screenshots across sizes. The stated viewport in a filename is the browser window before full-page capture.

Visual review led to reduced heading focus decoration, tighter doctor panel spacing, a more visible switch, reliable return of focus from dialogs and Bengali service labels. Direct URLs were retested after separating the calendar and client module names from their navigation paths. The final contact sheets and representative rendered PDF pages were inspected again. All 15 PDF pages rendered to local images. The review uses actual screen captures, the existing logo and embedded Bengali type. The ZIP was checked against the selected review files and read back with integrity checks.

**Interactive checks passed**

- Changed all four personas, compared restricted fields, expanded/collapsed navigation, used notifications, selected a reporting period, switched language and checked reload isolation.
- Located a family by phone with Ctrl+K, opened the pet, searched by name, selected and cleared a row and paged through the directory. Sorted and filtered by species. On a 390px phone layout, registered a family with Bengali digits and found the record with Bengali text and English digits. Checked required fields, shared-phone warning, invalid photo feedback, two valid local images and a newly linked pet.
- Created an appointment, exercised conflict feedback, navigated the week, checked in, rescheduled and cancelled. Saved a note and recovered it after a template, draft, finalized version and print preview. Completed the visit and checked invalid and other-doctor visit links.
- Tested an unavailable pack quantity, added a brush to a consultation and a strip, and checked ৳1,135.00 less ৳25.25 discount and ৳400.10 paid leaves ৳709.65. Compared receipt and saved invoice. Verified the stock change from 28 to 18, then received two units for 20. Separate checks covered negative-stock prevention, an adjustment, duplicate return intake and cash count visibility on the manager screen.
- Opened the mobile drawer, reset the data and exercised showcase loading, empty, error, retry, validation and switch states. Tab stayed inside the command dialog over 24 transitions. Escape restored the opening control for search and drawer examples. Reduced motion was enabled for the captures.

**Accessibility scope.** Actions have text or accessible names, form controls have labels, urgent states include text/icons and keyboard focus has a 3px outline. Sample token contrasts against white were 14.15:1 for primary ink, 5.27:1 for muted text, 5.29:1 for brand and 7.47:1 for critical text. These are calculated token pairs. Screen-reader output, chart alternatives, all color combinations, high zoom, reflow under text resizing, complete focus order, physical touch targets and multiple browser/OS combinations still need independent checks.

**Preservation.** Existing public, campaign, admin and customer pages and providers were left in place. Local application smoke checks included clinic contact, campaign landing and staff booking details/ticket, storefront paging, product editing and uploads with test doubles, checkout retry, cancellation and stock recovery, customer account orders/invoice, admin customers, settings, payment controls and protected access. Existing session, authorization and private cache regression cases passed. The production preview path reached the existing missing-page behavior. The frontend build contained 1,905 modules and no preview route, demo selector, sample SKU, fixture medicine, preview font alias or storage key found by the marker scan. No database schema, production route, API contract, session code, dependency, actual price or earlier PDF was changed.

## Document follow-up and approval gates

The [earlier print evidence](phase-03b-01-01-concurrency-verification.md) remains separate. The new review PDF is a design presentation. The in-app paper views are layout demonstrations. Carry these requirements into the production document work.

| Area | Future acceptance |
| --- | --- |
| Letterhead and patient | Stronger clinic letterhead with confirmed address and contact details. Include species, breed, age, gender and weight. Show prominent medical and allergy alerts. |
| Clinical document | Separate observations and diagnosis. Provide doctor registration and signature information. Use reviewed Bengali and English copy and approved clinical fields. |
| Invoice | Content-driven pagination. Short invoices fit a single page. Continuation pages repeat table headings, show correct page numbers and have no unnecessary blank sheets. Include cashier, payment and transaction information. |
| Receipt | Verify legibility on black-and-white thermal hardware with length driven by the line items and footer. |
| Verification | Functional privacy-preserving QR checks need D22b audience, disclosure, revocation and consent decisions. Keep private documents inaccessible by default. D22a administrator MFA remains an independent gate. |

### Remaining decisions and limits

- **D12, D11, D13.** Obtain the separate dashboard reference or a written direction for its absence. Review information priority, desktop density, navigation, mobile use, bilingual terms and fonts with the owner and staff. No owner-approved visuals, hosted one-second search benchmark or timed two-minute registration acceptance are implied.
- **D01–D04, D10, D15–D17.** Confirm staff actions and access, shared contact handling, care dates, consent, signed-file policy and medical alert visibility. A qualified veterinarian must approve drug data, substitution and dose rules before any calculator is enabled. No clinical or messaging policy is inferred from the examples.
- **D05–D07, D18–D21.** Confirm units, cost and revenue basis, discounts, payments, refund authority, drawer rules, return disposition and commission definitions. There is no posting, refund, reconciliation service or financial authorization in the preview.
- **Operational limits.** The demo resets on reload, has no multi-user updates and uses one illustrative stock lot per SKU. Planned menu entries, private file delivery, clinical signing, background reminders, QR checks, production permissions and multi-user conflicts require their own implementation and acceptance. No dark mode or physical printer certification is included.

### Recommendation for 3B.UI.2

Ready for a **design review and refinement cycle**. Start with the [checklist](phase-03b-ui-01-artifacts/design-approval-checklist.md), record the owner's visual reference and decisions, and try intake, consultation and payment with representative staff. Resolve accessibility findings and labels on the agreed devices, then recheck the same bilingual captures and keyboard journeys. Obtain recorded approval of the version and exceptions before promoting shared patterns. Neither 3B.UI.2 nor 3B.2 was started. No deployment or production integration is authorized by this report.
