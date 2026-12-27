# Revised system architecture

V2 specifies changes in the [comparison matrix](01-v1-v2-comparison.md). Keep V1-compatible invoice sequencing, pharmacy velocity reports, staff reporting boundaries, opt-in/template rules, PDF sharing, secret management, privacy requests, device coverage and two-week UAT. The owner resolves disagreements. Architecture uses current source and stabilization evidence for existing behavior.

| Boundary | Reuse | V2 design |
| --- | --- | --- |
| Browser | React, Tailwind, shadcn, Router, TanStack Query, Zod forms, staff/customer contexts and private caches | Bilingual and responsive staff workflows, critical badges, clinical timeline, cashier tasks and scoped dashboards. |
| API | Express/TS request pipeline, existing routes, current state machines, JWT and live-session checks | Repositories, resource/action/field authorization, admin MFA, clinical and financial commands, OpenAPI with contract CI. |
| Persistence | MongoDB during preparation, PostgreSQL with Drizzle/pg after cutover, existing IDs and historical snapshots | Trigram search, row-scoped calendar locks, normalized clinical tables, shared inventory/receivable authority. |
| Async | Existing SMTP adapter, PostgreSQL durable intent design | SMS, emergency broadcast, webhooks, reminders and provider failover after committed state. |
| Files | Existing Cloudinary ownership, historical order links and document contracts | Medical assets via private S3-compatible objects, authorized signed access, Bengali print and authenticity QR. |
| Operations | Stabilization fixtures, local tests and parity gates | CI/CD, migration readiness, sanitized monitoring, restore, OpenAPI and owner handoff. |

Keep one modular Express application with explicit transaction and repository boundaries. Use Drizzle for typed access and narrow reviewed SQL for extensions and complex locks. Use pg pool sizing based on selected deployment limits. V2 suggests NestJS, Django/FastAPI, Redis/BullMQ or Celery, S3 or R2, Puppeteer or WeasyPrint, Docker/VPS, GitHub Actions and Sentry. Keep Express and React. Trial private S3-compatible storage and HTML-to-PDF for Bengali. PostgreSQL remains the job-intent authority. Add Redis/BullMQ as an optional delivery transport or cache only when measured need and operations capacity justify it. Provider submission never commits a clinical or billing transaction. [PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html) · [OpenAPI specification](https://spec.openapis.org/oas/latest.html)

```mermaid
flowchart LR
  Browser[React staff and customer clients] --> API[Express API and scoped authorization]
  API --> DB[PostgreSQL business authorities]
  API --> Files[Private assets and product CDN]
  API --> Verify[Minimal authenticity check]
  DB --> Jobs[Outbox and worker]
  Clock[09:00 Asia/Dhaka scheduler] --> Jobs
  Jobs --> Providers[WhatsApp, email and SMS]
  Providers --> API
  Mongo[Authoritative MongoDB before cutover] -. isolated parity import .-> DB
```

## Early UI/UX and localization milestone

Run a dedicated UI/UX milestone alongside Phase 3B.1, corresponding to V2 §10 p6 weeks 1–2. Inventory and preserve the public site, storefront, vaccination campaign, customer dashboard and branding, including their routes and navigation. Map future authorized customer extensions into the established account shell. The public clinic booking portal remains future scope.

| Review artifact | Required coverage |
| --- | --- |
| Staff information architecture and navigation | Show role-specific landing pages, menus and resource actions. Doctor workspace covers calendar, consultation, clinical history and prescribing. Reception covers intake, appointment, billing, returns intake and cash closing. Manager covers pharmacy, stock, alerts and scoped reports. Administrator covers staff, roles, MFA, settings and audit. Include denied routes and sensitive field restrictions. |
| Workflow wireframes | Client/pet profiles, appointment calendar and rescheduling, consultation and attachments, pharmacy and stock, billing/payment/returns/cash, and role-scoped dashboard cards and drilldowns. Mark the owner dashboard design reference as pending. |
| Responsive design system | Review desktop, tablet and mobile in both languages. Reuse Tailwind/shadcn, brand tokens, forms, tables, dialogs and status patterns. Include keyboard/focus, table reachability, validation, errors, loading, empty and stale states and role scoping. |
| Owner approval | Walk through each role's key tasks and public/customer preservation map. Record artifacts by version, role, locale and viewport, with owner/delegated reviewer sign-off and unresolved items. Approve shared patterns and workflow wireframes before broad CRM UI work. Track dashboard visual approval as a separate D12 gate before Phase 11A visual implementation. |

Phase 3B.1 may prepare wireframes, resource contracts and isolated fixtures without applying visual changes to current routes. The signed review is milestone completion evidence. No approved dashboard design is assumed.

| Localization boundary | Early foundation |
| --- | --- |
| Switching and persistence | Support Bengali and English with proposed `bn-BD` and `en-BD` display locales. Persist anonymous locale locally and authenticated preference per account and realm when its profile adapter is available. An explicitly chosen account preference takes precedence over a designated device preference or approved existing route default. Clear account-specific state on sign-out/session change. Preserve routes, identifiers and branding. |
| Resources and errors | Organize versioned namespaces for navigation, common actions, forms, validation/error text, dashboard and table labels, and individual modules. Use stable validation codes/field paths with localized maps, approved fallback and key-coverage checks. Keep legacy message contracts intact. |
| Notifications and documents | Version both language templates and record chosen locale and template version at creation/issuance. Preserve historical reprints and job replay. Exercise Bengali conjuncts, vowel signs, mixed scripts and embedded fonts in the first-week samples. Preserve source clinical text and English medicine/generic names verbatim. |
| Time, currency and layout | Use Asia/Dhaka for business dates and schedules, with UTC instants and date-only fields kept distinct. Format exact BDT for the selected locale and preserve stored amounts and pricing. Validate Bengali fonts, long labels, mixed script, keyboard and visual overflow across all three viewport classes. |

Introduce reusable resource and preference boundaries before broad CRM UI work. Wire persistence into the compatible account adapters in Phase 3B.2 and prove bilingual component states before starting new production screens. [Roadmap](08-implementation-roadmap.md) · [Acceptance plan](10-acceptance-and-testing.md)

## Search and operational freshness

Use GIN `gin_trgm_ops` for normalized client/pet name and approved generic medicine searches and a B-tree for normalized phone exact or bounded prefix searches. Keep original Unicode and original phone display. Canonicalize supported Bangladesh local/international forms and Bengali/ASCII digits into one lookup key, and preserve existing validation and duplicate review. Benchmark both scripts, short inputs and role-filtered results at 10,000+ clients. Test query plans against the chosen locale and representative data. [PostgreSQL trigram index support](https://www.postgresql.org/docs/current/pgtrgm.html)

Use short scoped row locks for calendars, stock balances, invoices and cash. Combine locks with eligibility and database constraints, acquire rows in canonical order, and use durable dedupe for both transactions and external actions.

For V2 §1 p1 and §7 p5, use targeted TanStack Query invalidation/refetch after a confirmed mutation plus bounded foreground polling for cross-user views. Refetch on focus or reconnection, pause or back off on hidden/offline/failing tabs, and show when the displayed revision was last refreshed or became stale. All commands still check authoritative state. [TanStack Query invalidation](https://tanstack.com/query/latest/docs/framework/react/guides/query-invalidation) · [TanStack Query options](https://tanstack.com/query/latest/docs/framework/react/reference/functions/useQuery)

The following are proposed engineering targets for D12/D13 confirmation. Measure p95 elapsed time from the committed source action to the new revision visible in an authorized, foreground online view, including projection time at agreed concurrent load. The initiating user should see a confirmed result within a proposed 5 seconds. Use the stock commit for threshold crossings and the eligible finance posting for commission.

| View | Initial foreground polling | Proposed cross-user p95 |
| --- | --- | --- |
| Appointment queue and rescheduling | 5 seconds | 10 seconds |
| Inventory quantity and availability | 10 seconds | 15 seconds |
| Low-stock alerts | 15 seconds | 30 seconds |
| Payment verification | 5 seconds | 10 seconds |
| Revenue summaries | 30 seconds | 60 seconds |
| Cash closing and approved corrections | 10 seconds | 15 seconds |
| Outstanding balances | 15 seconds | 30 seconds |
| Commission reports | 60 seconds | 120 seconds |

Scope query keys and invalidation to realm, account, session scope, allowed resource, active filters and result locale where relevant. Backend authorization and field projections remain authoritative for each fetch. Drop scoped data and late replies on role/session changes and logout.

Consider Server-Sent Events only if measured polling misses the approved freshness or load target and hosting supports authenticated streams. Send scoped invalidation hints, reauthorize, handle reconnect with a normal scoped GET, and keep private fields out of events. A future bidirectional interaction requirement could justify WebSockets. Current views need committed read updates and ordinary mutations, so polling and invalidation are sufficient for initial delivery subject to testing. [MDN server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)

## Future expansion boundaries

Grooming could later reuse client/pet links and a service catalogue. Boarding can add a separate capacity model. Loyalty and annual memberships can add entitlements and point events separate from verified payments. A public clinic portal or native app needs separately approved identity and privacy authority. Payment gateways can later provide normalized receipt claims. Multi-branch can extend cash, stock and scheduling by location. The present core operates at one site and keeps existing e-commerce and vaccination registration. These extension points require no new speculative infrastructure.
