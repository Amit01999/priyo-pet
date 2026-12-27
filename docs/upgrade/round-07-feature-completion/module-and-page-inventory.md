# Functional module and page inventory

The isolated functional application uses its own PostgreSQL data. Approval-dependent actions remain governed by role and policy. The design preview serves a separate reference.

| Audience | Routes or sections | Connected data and actions |
| --- | --- | --- |
| Public | /, /shop, /shop/:slug, /campaigns/:slug | Site/contact content, catalogue, categories, variants and active campaign applications. |
| Customer identity | /account/login, /account/register | Login, registration, refresh and scoped private session. |
| Customer account | /account, /account/profile, /account/cart, /account/orders, /account/orders/:id | Summary, tracking, invoice, return status, profile, locale, privacy requests and bounded authorized releases. |
| Checkout | /cart, /checkout, /order-confirmation/:id | Authoritative quote and inventory, manual payment claim, replay and current state. |
| Staff entry | /admin/login, /admin/workspace?view=overview | Individual login, MFA policy flow, role dashboard, scoped navigation and queries. |
| Shop administration | /admin/shop-dashboard, /admin/products, /admin/categories, /admin/shop-orders, /admin/customers, /admin/shop-settings | Catalogue/image edits, archives, order processing, decisions and recoveries, customer directory and delivery settings. |
| Campaign administration | /admin/dashboard, /admin/appointments, /admin/slots | Campaign selection, statistics, walk-ins, verification, cancellations, export, ticket and slot controls. |
| Registry | Workspace clients: directory, record and registration. Record sections include overview, pets, appointments, documents and manage. | Client contact and notes, opt-in/opt-out, identity review, pet registration and private photos. |
| Clinic | Workspace calendar: queue, availability, booking, follow-up and preventive. Assigned visits use visit and visitSection identifiers for consultation, history, documents and prescriptions. | Schedule and queue, arrival and reschedule, consultation, measurements, clinical notes, checkups/vaccination/deworming, attachments, consent attestation, assigned consultation history, versioned prescription templates and PDFs. |
| Pharmacy | Workspace pharmacy: catalogue, purchases, batches and reconciliation. | Medicines, suppliers, purchase receipts, unit factors, lot availability, expiry, movement, adjustment, reconciliation and a read-only linked SKU allocation review with a missing-evidence filter. |
| Billing and cash | Workspace billing: pos, invoices, outstanding, cash and returns. | Catalogue and client/visit selection, draft/issued documents, issued balances grouped by client, approved receipts, adjustments and refunds, cash close. |
| Communication | Workspace comms: queue, inbox, templates and reminders. | Jobs, failed or uncertain delivery filter, delivery attempts, secure template reply, consent, reminder and approved emergency queuing. |
| Reports | Workspace reports: operations, products and commissions. | Date-bounded CSV/PDF, stock and finance, separated refund/credit reporting, supplier and clinician data. |
| Staff and access | Workspace staff: directory, create and customer-links. | Staff lifecycle, recovery, role assignments and identity approval where authorized. |
| Settings and operations | Workspace settings: business, permissions, operations and privacy. Audit: activity and backups. | Business settings, area restrictions, worker and backup status, audit and privacy review. |
| API and operator tooling | /api/openapi.json, /api/docs and local PostgreSQL scripts. | API documentation, backup and restore, worker scheduling and reconciliation. |

Workspace section links use /admin/workspace?view=module&section=section. Individual roles see the sections their existing scope allows. Unknown routes use the existing 404 page.
