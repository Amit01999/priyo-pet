# Round 7 local verification

The checks used the functional PostgreSQL application at [127.0.0.1:5176](http://127.0.0.1:5176), its [API](http://127.0.0.1:4406/api/readiness) and the isolated PostgreSQL 18.7 development instance on port 55432. The [design preview](http://127.0.0.1:5187/design-preview) remained separate. The existing development database received the additive workspace migration `0032_registry_identity_details.sql`. Synthetic accounts and records supplied the evidence. No production data, real payments or external messages were involved.

## Runtime checks

All six synthetic roles signed in. Ten distinct targeted API check groups passed. The scope of each result matters, especially when the local database has no eligible financial postings.

| Check | Result and limit |
| --- | --- |
| Registry and consent | The receptionist saved contact notes, a WhatsApp destination and pet details. The values survived a new read. Stale updates returned 409. A changed destination revoked earlier consent. Customer credentials failed on staff routes. |
| Private files | A synthetic PNG was saved and retrieved with a one-use grant. A customer was denied and replay returned 404. JPEG, size limits and cleanup need separate fixtures. |
| Preventive care | The saved checkup remained a checkup in clinical history and due lists. The receptionist received a redacted list and could not access the management query. No reminder was dispatched. |
| Prescription | An assigned doctor issued a synthetic layout sample, downloaded a PDF containing the Bengali font and reviewed the preview. Receptionist access returned 403. The sample contains no medication advice. |
| Templates | A doctor edited a saved template. A subsequent read returned its revision, stale submission returned 409 and the issued prescription retained its earlier directions. Receptionist access was denied. |
| Consultation history | The assigned doctor saw the finalized consultation and issued prescription count. Customer and receptionist reads were denied. Invalid pagination returned 400. |
| Outstanding balances | The manager total agreed with the management dashboard. The receptionist view applied its own-invoice scope. The doctor was denied. Both allowed lists were empty, so positive balances, partial receipts and cross-cashier separation still need fixtures. |
| Stock | The management report and dashboard agreed on 18 reorder records among 40 medicines. A doctor could not read the manager subscription. The test did not adjust stock. |
| Lot evidence | The linked SKU deduction query accepted management and denied the doctor and receptionist. Invalid filter values returned 400. Both lists were empty. The allocation match and mismatch cases need approved historical fixtures. |
| API description | The [live specification](http://127.0.0.1:4406/api/openapi.json) included 247 distinct operation IDs. Of those, 93 had validator-derived requests and 239 had explicit responses. These counts overlap. Zero were inventory-only in this profile. Selected registry, multipart, return, PDF, campaign and billing contracts were checked. Runtime parity for every schema and error remains open. |

## Functional Chromium review

Independent browser contexts used the six development accounts. The checked desktop screens fit the viewport. The 390-pixel reviews concentrated on the original chart, stock and medical layout defects. The desktop and mobile samples are evidence for individual workflows.

| Role | Interaction and evidence |
| --- | --- |
| Super administrator | [Overview](screenshots/superadmin-overview.jpg) rendered in the staff application. |
| Administrator | The [collection chart](screenshots/admin-collections-30-days.jpg) resized on initial render, rail collapse, [mobile width](screenshots/admin-collections-mobile.jpg) and a 30-day switch. Saved Bengali preferences carried between [shop](screenshots/admin-shop-dashboard-bn.jpg) and [campaign](screenshots/admin-campaign-bn.jpg). The [product form](screenshots/admin-product-form-bn.jpg), order details, appointment controls and customer detail showed localized text. |
| Manager | The [comparison chart](screenshots/manager-collections-30-days.jpg) followed the same size and period checks. The [Bengali stock journal](screenshots/manager-stock-journal-bn-390.jpg) rendered readable label/value rows and a status badge. The [linked lot evidence](screenshots/manager-lot-evidence-bn.jpg) filter switched to missing or mismatched evidence and displayed its empty state. |
| Doctor | The [Bengali mobile overview](screenshots/doctor-dashboard-bn-390.jpg), [assigned history](screenshots/doctor-checkup-history.jpg), [template editor](screenshots/doctor-template-editor.jpg) and [private preview](screenshots/doctor-prescription-preview.jpg) opened. The [rendered prescription](screenshots/doctor-issued-rx-page-1.png) shows the bilingual layout and signer snapshot. |
| Receptionist | The [pet profile](screenshots/receptionist-pet-profile.jpg) and [private photo](screenshots/receptionist-private-photo.jpg) reopened after navigation. The [balance list](screenshots/receptionist-outstanding.jpg) stated its own-invoice scope. The [message review](screenshots/receptionist-review.jpg) opened with the failure filter selected. |
| Customer | The [account](screenshots/customer-overview.jpg) and [checkout](screenshots/customer-checkout.jpg) rendered. The [closed campaign notice](screenshots/campaign-closed-bn.jpg) switched languages while registration remained closed. No booking or payment was submitted. |

The [initial walkthrough](screenshots/observations.json) recorded a missed stock action selector. The [manager follow-up](screenshots/observations-followup.json) used the actual button text and confirmed the dialog. The [clinical follow-up](screenshots/observations-extra.json), [administration, reception and customer checks](screenshots/observations-admin.json) and [lot review](screenshots/observations-manager.json) record the additional interactions. Initial navigation timeouts after restarting the local services cleared when the frontend finished loading and the browser wait allowed for startup.

## Build and register checks

| Check | Result |
| --- | --- |
| Frontend TypeScript | Passed with `node.exe node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json`. |
| Backend foundation TypeScript | Passed with `npm.cmd run typecheck:foundation --prefix server`. |
| Backend production build | Passed with `npm.cmd run build --prefix server`. |
| Frontend production build | Passed with `npm.cmd run build`. The existing Browserslist age and large bundle warnings remain. |
| Register and report integrity | All 86 IDs, PDF references and statuses agree with the master requirements and tracker. The 12 baseline records and 24 parent decisions remain. All relative links in this report, the tracker and the checkpoint resolve. |

## Scope of acceptance

The live prescription check caught a timestamp rendering failure. The revised renderer formats the timestamp in Asia/Dhaka and produced the inspected PDF. Clinic invoice output was reviewed in code. Issuing, collecting, refunding and printing a new clinic invoice need authorized fixtures and physical print review. Document verification QR, clinical rule activation, live messaging, privileged rollout and hosted restoration remain gated.

The public campaign remained closed during verification. The booking form and validation translations were reviewed in source, while the browser exercised the closed notice. The owner-supplied consent text remains in its original language. No authorized local product image set was available to replace the synthetic catalogue placeholders.

The complete regression suite, benchmark, staff trial, staging, production migration and formal acceptance belong to subsequent work. See the [Round 8 plan](round-08-preparation.md) and [remaining implementation register](remaining-work.md).
