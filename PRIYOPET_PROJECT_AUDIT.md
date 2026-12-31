# PriyoPet project audit

**Snapshot** — repository HEAD `33bfc62` dated 2026-10-17. Audit date 2026-12-22 in Asia/Dhaka.

## Executive summary

PriyoPet Khulna combines a public veterinary-clinic website, a rabies-vaccination campaign booking system, and a pet-accessories shop. Staff administer the campaign and shop in one portal. Customers can register, maintain a shipping profile, shop, and track their orders. Campaign applicants submit guardian and pet details without a shop account. The two workflows share an API deployment, operator portal, and manual bKash payment pattern. Their records and lifecycle rules are separate.

The repository contains a React single-page app, an Express API with 66 method/path registrations, and 12 Mongoose models. The campaign has a six-step public booking form and MongoDB-backed appointment handling. The checked-in frontend switch hides the form, and the checked-in seed specifies a July 2026 window. The shop has wired product, cart, order, fulfillment, invoice, and dashboard flows. Payment is sent externally using bKash Send Money and recorded by reference. Staff verify references manually.

| Highest-impact finding | Evidence and impact |
| --- | --- |
| Admin API authorization boundary fails by inspection | Admin and customer access tokens share a signing secret. The admin verifier accepts a valid signature without checking the admin role or token domain, and the role guard is unmounted. Customer bearer tokens therefore satisfy the mounted admin middleware, although other checks may still affect individual handlers. See A1. |
| Payment, booking, order, and stock updates can diverge | Manual status actions can confirm a pending booking or approve a pending order while payment remains unresolved. Verification is split across writes. Order cancellation changes stock before updating the order, and variants are restored by mutable label. See A3–A5. |
| Several visible workflows have concrete defects | The general clinic request form only acknowledges locally. The admin customer directory consumes `id` while its endpoint returns `_id`. The delivery fee update sends competing MongoDB operators for the same field. The appointment export ignores the payment-status filter. See A6–A9. |
| Shop and campaign operations cover a limited domain | Pet information is an appointment snapshot. Customer contacts are shop accounts and campaign guardians are separate records. Inventory consists of product/variant stock counters. There is no evidence of a pet chart, clinic-wide scheduling, courier integration, payment gateway, or refund ledger in the route/model inventories. |

### Audit scope and verification

- Reviewed the tracked first-party project at a clean baseline of 312 files, including source, entry points, manifests, lockfiles, sample configuration structure, deployment config, seeds, tests, and static asset inventory. Treated generated output and installed dependencies as build artifacts. The ignored runtime environment file was excluded from content review.
- Verified the source call chains against route mounts, controllers, services, persistence fields, and indexes. Reconciled the API catalog against all 66 registered method/path pairs. Frontend app, Vite config, and backend TypeScript checks passed with `--noEmit --incremental false` using the installed local compilers.
- Business flows were assessed from code and existing test source. No app/browser session, API requests, DB connection, DB-backed tests, builds, seeds, migrations, deployments, or external service calls were made. Deployment settings, environment values, actual indexes, stored data, and production behavior remain unverified.
- Feature labels in §6 describe implementation completeness at the scope stated in each row. They do not imply runtime test execution. Findings labeled conditional identify an explicit risk in the code whose outcome depends on state, concurrency, configuration, or infrastructure.

## 1. Project overview and architecture

### Stack and project layout

| Area | Implementation |
| --- | --- |
| Browser | React 18.3 and React DOM, TypeScript 5.5 range, Vite 5 with React SWC, React Router 6, TanStack Query 5, Axios, React Hook Form, Zod 3, React Helmet Async. |
| Presentation | Tailwind CSS 3.4, PostCSS and Autoprefixer, shadcn/ui source wrappers over Radix, Lucide, Sonner and Radix toast, class-variance-authority, clsx and tailwind-merge. The library includes Recharts, Embla, Vaul, cmdk, react-day-picker, input-otp, and resizable panels. Installed UI libraries alone carry no evidence of a product feature. |
| API and persistence | Node ESM with Express 4, TS compiler targeting ES2022 and NodeNext, MongoDB via Mongoose 8, Zod 3, dotenv. HTTP middleware includes Helmet, morgan, cookie-parser, CORS, compression, express-mongo-sanitize, express-rate-limit, and Multer. |
| Identity, documents, delivery | jsonwebtoken, bcryptjs, Node crypto for refresh tokens, PDFKit and qrcode, ExcelJS and a local CSV formatter, Nodemailer SMTP, Cloudinary SDK. |
| Build and verification | Separate npm manifests and lockfiles at root and `server/`, plus a checked-in root `bun.lockb`. Vite dev/build/preview and ESLint at root. `tsx` dev/seed runners, `tsc` build/typecheck, Vitest, Supertest and mongodb-memory-server in `server/`. Root ESLint excludes `server` and `dist`. Frontend app TypeScript has `strict: false`, while Vite config and backend TypeScript run in strict mode. See `package.json`, `server/package.json`, `tsconfig*.json`, `server/tsconfig.json`, and `eslint.config.js`. |

The npm lockfiles resolve React 18.3.1, Router 6.27.0, Query 5.59.16, Axios 1.18.1, Vite 5.4.10, TypeScript 5.6.3 and Tailwind 3.4.17 at root. The server resolves Express 4.22.2, Mongoose 8.24.1, Zod 3.25.76, TypeScript 5.9.3, Vitest 1.6.1, Cloudinary 2.11.0, Nodemailer 9.0.3 and PDFKit 0.19.1. These are lockfile versions. Hosted versions were outside the audit.

| Path | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/App.tsx` | Bootstrap, global providers, route tree and guard boundaries. |
| `src/pages/` | Homepage, campaign, 404, and `shop/`, `account/`, `admin/` route components. |
| `src/components/` | Public sections and feature components under `campaign/`, `shop/`, `admin/`, `auth/`, with UI primitives under `ui/`. |
| `src/contexts/`, `src/hooks/`, `src/lib/` | Identity and campaign selection, page helpers, domain formatting, typed REST wrappers and form validation. |
| `src/config/`, `src/content/campaigns/`, `src/assets/`, `public/` | Clinic hours, frontend booking gate, compiled campaign content, sponsor and product assets, branding, imagery, bKash QR asset, robots directives and placeholder. |
| `server/src/` | App, configuration, routes, controllers, services, schemas, validation, middleware, notifications, utilities, errors, Express request typing and seed scripts. |
| `server/api/index.js`, `server/assets/`, `server/public/` | Vercel function, embedded PDF logo and Bengali fonts, static API landing asset. |
| `server/tests/`, `server/scripts-dev/` | Unit/integration test source and dev Mongo launcher. |

### Execution and deployment

`src/main.tsx` renders `App`. A single QueryClient, Helmet, customer auth, Tooltip and both toast renderers wrap BrowserRouter. Most routes load lazily through Suspense. Admin auth is mounted on the `/admin` branch. Customer and admin wrappers use separate Axios clients, in-memory access tokens, and refresh endpoints. Public calls currently reuse the admin-capable Axios client. Requests use `VITE_API_BASE_URL` with a localhost fallback. No dev reverse proxy is configured in `vite.config.ts`, which binds port 8080. The standalone API defaults to port 4000.

`server/src/index.ts` connects MongoDB and waits for model initialization before listening. `server/api/index.js` imports compiled Express modules from `server/dist/`, shares app and connection initialization per warm function instance, and resets its connection promise on failure. Root `vercel.json` rewrites SPA URLs outside `/api/` to the frontend entry. `server/vercel.json` configures a separate build and rewrites to the API function with a 30-second maximum duration. The repo describes a frontend/API deployment split. The live topology, domains and function asset packaging were outside this audit. `server/public/index.html` is present as an informational asset. Express mounts the API and fallthrough handlers, with no static middleware in `app.ts`.

The logical request path is **route component → query or mutation → REST wrapper → Express router and middleware → Zod/controller → domain service → Mongoose → MongoDB**. Controllers also handle document response headers. Payment outcomes can call notifications, which in turn can generate PDFs. Product upload streams a file buffer to Cloudinary before a separate product save writes asset references.

## 2. Frontend

### Public and storefront routes

Routing evidence for all tables is `src/App.tsx`. Paths in the component column are relative to `src/pages/`.

| Route | Page | Observable source behavior |
| --- | --- | --- |
| `/` | `Index.tsx` | Header and responsive marketing hero, about, doctors, three live featured products, testimonials, clinic request/contact section, footer. Header supports same-page hashes and links back to homepage hashes from other pages. |
| `/campaigns/:slug` | `CampaignLanding.tsx` | Requires a matching frontend content entry, fetches active campaign data, renders localized event copy and SEO, schedule/availability, instructions, closed notice or form, FAQ, venue map and WhatsApp link. Local registry currently contains `rabies-vaccination-2026` only. |
| `/shop` | `shop/Shop.tsx` | Public product grid, text search, category selector and add-to-cart from product cards. Requests the newest matching 24 products with no next-page control. |
| `/shop/:slug` | `shop/ProductDetail.tsx` | Fetches enabled product and related products. Displays gallery, description, regular/discounted prices, variant picker, current stock and quantity controls. Add to cart sends authenticated customers to the cart API, and guests are sent to login with a return route. |
| `/cart` | `shop/Cart.tsx` | Customer guarded, public site shell and shared `CartContent`. |
| `/checkout` | `shop/Checkout.tsx` | Customer guarded. Prefills saved shipping details, collects address/district/notes, fetches merchant instructions, displays cart totals/manual bKash information, requires reference and attestation, places the order and navigates to confirmation. |
| `/order-confirmation/:id` | `shop/OrderConfirmation.tsx` | Customer guarded. Fetches the owned order for its number and renders acknowledgement and shop/account links. Failure after loading also renders the success message. |
| `*` | `NotFound.tsx` | 404 presentation, console diagnostic and home link. |

### Homepage and campaign components

| Component group | Source and functionality |
| --- | --- |
| Shared navigation and footer | `src/components/Header.tsx` uses responsive navigation, shop link, account entry/logout and total quantity badge from authenticated cart data. `Footer.tsx` renders static brand/contact/hours, service and quick-link anchors and social labels. Several footer links are placeholders or target absent sections. |
| Clinic content | `HeroSection.tsx` has responsive imagery, marketing metrics, service-hour badges, vet scrolling, social links and a fixed campaign slug in booking navigation. `AboutSection.tsx`, `DoctorCards.tsx`, and `TestimonialsSection.tsx` are static content components. `config/serviceHours.ts` holds full, compact and summary copy. `ServicesSection.tsx` and `VetsSection.tsx` exist but are absent from the rendered homepage. The live `FeaturedProducts.tsx` owns `#services`, so that header anchor leads to products. |
| Clinic contacts and general request form | `BookingSection.tsx` contains clinic details, hours and a Google map plus a general appointment request with owner, phone, pet, service, preferred date/time and notes. Services/time slots are local arrays. Submit logs the input and shows a success alert without API submission or dispatch. |
| Campaign display | `src/components/campaign/` contains `CampaignHeader`, `CampaignHero`, `CampaignInfo`, `CampaignSchedule`, `CampaignInstructions`, `CampaignFaq`, `CampaignVenue`, `BookingClosedNotice`, and shared `SlotGrid`. Campaign fields and day state come from the API, while SEO, illustrations, instructions, FAQ and consent copy come from the module in `src/content/campaigns/`. Schedule requests availability per campaign date. UI distinguishes closed days and full days. Slot grid supports customer selection and admin block/unblock modes. |
| Campaign application | `src/components/campaign/AppointmentForm/` contains `AppointmentForm` and six steps: `StepGuardianInfo`, `StepPetInfo`, `StepHealthInfo`, `StepSchedule`, `StepReviewConsent`, `StepPayment`. Uses client Zod validation, date/slot query, review, consent, QR/payment instructions, reference and payment attestation. Slot conflicts return the user to the schedule step. Success renders saved date, time and slot. The current source has `IS_APPOINTMENT_BOOKING_OPEN = false`, so this UI is gated. |
| Reusable commerce | `src/components/shop/ProductCard.tsx` provides card imagery, variant switching, savings and stock badges, detail links and add-to-cart. `CartContent.tsx` is shared by both cart pages. Both rely on `src/lib/api/shop.api.ts`. |

### Design system and reusable pieces

- `src/index.css`, `tailwind.config.ts`, and `components.json` provide global tokens, shadcn conventions, responsive container layout, animation utilities and reduced-motion rules for the custom animations. Current branded pages use inline dark green, pale green and orange utility values extensively alongside Tailwind semantic colors. The HTML loads Poppins, Open Sans, DM Serif Display, Inter and Bengali serif/sans families. Bengali-first customer and campaign copy sits alongside English admin and some English public/UI and email copy. There is no mounted locale switch or dark-theme toggle.
- The 49 `src/components/ui/` modules include accordion, alert, alert dialog, aspect ratio, avatar, badge, breadcrumb, button, calendar, card, carousel, chart, checkbox, collapsible, command, context menu, dialog, drawer, dropdown menu, form, hover card, input, input OTP, label, menubar, navigation menu, pagination, popover, progress, radio group, resizable panels, scroll area, select, separator, sheet, sidebar, skeleton, slider, Sonner, switch, table, tabs, textarea, toast, toaster, toggle, toggle group, tooltip and the toast-hook export. Feature use varies. The sidebar has responsive collapse behavior, and the form wrappers unify labels, controls and validation messages.
- App helpers include `src/hooks/use-mobile.tsx`, `use-toast.ts`, `useScrollToHash.ts`, `src/lib/scrollToSection.ts`, `utils.ts`, `bengaliDate.ts`, and `orderStatusBadges.ts`. `src/App.css` is scaffold CSS without an import in the entry tree. Admin page headers, section and stat cards, empty state, tables, status styles and detail dialogs are under `src/components/admin/`.

## 3. Admin panel and CRM

`/admin/login` uses `AdminLogin.tsx`. Protected `/admin` renders `AdminLayout.tsx` and redirects its index to `/admin/shop-dashboard`. The layout shows an operator email, logout, responsive nav and a campaign selector. `AdminCampaignContext.tsx` loads active campaigns and sets the first returned campaign as the default. The menu and route tree apply identical UI access to both stored admin roles. Backend authorization findings are in §5 and A1–A2.

| Sidebar/menu | Route and page under `src/pages/admin/` | Implementation and limits |
| --- | --- | --- |
| Shop Dashboard | `/admin/shop-dashboard` · `AdminShopDashboard.tsx` | Live product/order totals, order status buckets, payment buckets, verified-order revenue, low-stock product count, 30-day new customers. `order.service.ts:getShopDashboardStats` reads `Product`, `Order`, `Customer`. Low stock covers enabled base products with stock ≤5 and enabled variant products with any variant ≤5. Revenue sums order totals for all verified payments, including delivery and any cancelled verified order. |
| Products | `/admin/products` · `AdminProducts.tsx` | Search, first 50, create/edit dialog, category assignment, enabled toggle, delete, image upload, simple and variant pricing/stock. `ProductFormDialog.tsx`, `ProductImageUpload.tsx` → `adminShop.api.ts` → `adminProduct.controller.ts` → `product.service.ts` → `Product`/Cloudinary. Inventory UI edits counters in the product form. |
| Categories | `/admin/categories` · `AdminCategories.tsx` | Lists categories, creates or renames by form and deletes. Backend accepts slug and active flag and public categories use active-only lookup, while the UI has no active toggle. Delete is direct and leaves product references. |
| Shop Orders | `/admin/shop-orders` · `AdminShopOrders.tsx` | Paginated search by order number, shipping name, phone or payment reference. Order-state filter, payment badges and detail dialog from selected list item. `ShopOrderDetailDialog.tsx` shows item snapshots, totals, shipping/payment details, verify/reject with optional reason, status progression and verified-order invoice. Status history is stored and rendered in the customer order detail. Backend payment filter exists without a UI control. |
| Customers | `/admin/customers` · `AdminCustomers.tsx` | Directory searches shop customer name/email/phone and shows first 50. Intended profile modal shows name/email, order count, verified spend and 10 recent orders. The list response uses `_id` and the View action reads `id`, blocking the UI detail flow. Detail API works as a source path by its own ID contract. Directory is read-only. |
| Shop Settings | `/admin/shop-settings` · `AdminShopSettings.tsx` | Reads and submits a single store-wide delivery fee in BDT. Default 60 through `ShopSettings`. A conflicting update in the server service affects save. No zone, courier or merchant-number editor. |
| Dashboard | `/admin/dashboard` · `AdminDashboard.tsx` | Selected campaign application count and booking/payment status buckets, today’s active records in Dhaka, and per-day capacity/booked/blocked/remaining. `dashboard.service.ts` aggregates appointments and composes virtual slots for each date. Completed records still occupy slots. Daily closure is tracked separately from raw capacity. |
| Appointments | `/admin/appointments` · `AdminAppointments.tsx` | Paged lists, status/payment/date filters and search on guardian, pet, phone or payment reference. CSV and Excel export. `AppointmentsTable` and `AppointmentDetailDialog` surface guardians, pet and health details, booking/payment state, notes, manual state change, verify/reject reason, verified ticket download and confirmed hard delete. Walk-in create and dedicated detail endpoint are server-side only. No staff reschedule or field editing beyond notes/status/payment. |
| Slot Management | `/admin/slots` · `AdminSlots.tsx` | Public campaign metadata plus admin date grid, availability totals, mark day open/closed, block/unblock using a fixed reason and save max daily capacity. Backend supports changing duration and registration window via config PATCH. UI does not send either field. |

There are two operational dashboards and an appointment export. Source has no corresponding menus or models for standalone pet/medical records, a consolidated guardian/customer CRM, staff or roles management, general clinic bookings, inventory movement/purchasing, refunds, standalone payment ledger, shipment tracking, shop reports/exports, or campaign CRUD. Appointment contacts and pet fields live in `Appointment`. Commerce customer and order history live in `Customer` and `Order`. Matching by email or phone is absent.

## 4. Customer dashboard and authentication pages

| Route | File under `src/pages/account/` | Available actions and connected data |
| --- | --- | --- |
| `/account/login` | `CustomerLogin.tsx` | Email/password, password visibility, submit, switch to registration. Restores the requested pathname on successful login when navigation state is available. |
| `/account/register` | `CustomerRegister.tsx` | Name/email/password, optional phone, client password confirmation, automatic sign-in on creation, link to login. Backend sets the refresh cookie and returns the customer view. |
| `/account` | `AccountOverview.tsx` | Welcome with customer name. Total orders from API count, pending/delivered/verified spend derived from the first 50 orders. |
| `/account/orders` | `AccountOrders.tsx` | First 50 owned orders, summary and status, link to detail, Pending order cancellation, verified order PDF download. |
| `/account/orders/:id` | `AccountOrderDetail.tsx` | Owned order, line items and prices, order and payment status, shipping, payment reference/rejection reason and status timeline. |
| `/account/cart` | `AccountCart.tsx` | Same backed cart as `/cart`, with quantity changes, removal, re-priced subtotal/delivery/total, and checkout navigation when available. |
| `/account/profile` | `AccountProfile.tsx` | View email, edit name, phone, address and district, update current auth context. Saved address/district are checkout defaults. |

`AccountLayout.tsx` provides Overview, My Orders, Cart and Profile, account identity and logout. `RequireCustomerAuth.tsx` waits for session restoration and redirects guests to login. The customer guard also covers cart, checkout and confirmation outside the account shell. The only persisted customer operations are account/profile, cart and orders. There is no customer-side clinic appointment list, ticket portal, pet profile, password recovery, email confirmation, password change, order amendment or refund action in the route and model inventory.

## 5. Backend and database

### HTTP pipeline and access control

- `server/src/app.ts` configures one trusted proxy hop, removes the framework header, applies Helmet and credentialed CORS for `FRONTEND_URL`, compresses responses, enables morgan outside tests, parses JSON with a 1 MB limit, reads cookies, sanitizes body keys, then mounts `/api`. `routes/index.ts` mounts all groups. The two public campaign routers share an entry prefix, and public campaign and shop routers use the same in-memory public read limiter.
- `middlewares/rateLimiters.ts` permits 10 login/registration requests per 15 minutes, 20 appointment submission/checkout requests per 15 minutes, and 60 public reads per minute. Limiter instances are reused across corresponding routes. Per-process memory means counts are local to a serving instance. `/api/health` itself returns a static success body. API initialization still waits for MongoDB under both normal entry points.
- `asyncHandler.ts` forwards errors. `errorHandler.ts` maps `AppError` and Zod errors to JSON and falls back to 500 for uncaught exceptions. `notFound.ts` provides a JSON 404. Normal data responses use `{ success, data, message? }`. Error responses carry `errorCode` and sometimes field errors. Paged results use `{ data, total, page, limit, totalPages }`. Files return binary or CSV content with attachment headers. Controllers parse with Zod directly. The generic `validate.ts` middleware is unused. Body sanitization is applied globally, while many route IDs receive only Mongoose casting.
- Admins are seeded or otherwise pre-existing. Customer self-registration stores a lowercased email and bcrypt password hash, then issues a bearer JWT and refresh cookie. Admin role values are `admin` and `superadmin`. Customer sessions use a `type: customer` access claim, and admin access contains `role`. Both JWT types use the same configured secret and default 15-minute expiry. The server stores separate hashed opaque refresh tokens with optional user agent, seven-day defaults and TTL cleanup. Login and refresh check `isActive`. Refresh revokes and reissues a token and revokes outstanding refresh sessions when a previously revoked token is presented. Logout revokes the presented refresh token and clears its cookie. Evidence is in `auth.controller.ts`, `customerAuth.controller.ts`, their services and the two refresh models.
- Cookies `refreshToken` and `customerRefreshToken` are HTTP-only, production secure, same-site lax, scoped to their respective auth route prefixes, with optional shared cookie domain. Access tokens are module-scoped in the SPA. Boot requests refresh from the proper context. Each Axios client retries a failed non-auth request once after a de-duplicated refresh within that client module. Logout and inactive accounts do not invalidate previously issued JWTs in route middleware. Customer order get/cancel/invoice scope DB operations by `customerId`. Admin domain and appointment campaign scoping have the defects in A1 and A2.

### Exhaustive registered API catalog

Each prefix below starts at `/api`. A suffix of `/` denotes the prefix itself. Names such as `adminProduct` refer to `server/src/controllers/adminProduct.controller.ts`. Route filenames are relative to `server/src/routes/`. “Admin middleware” means the mounted guard described above.

#### Public and admin authentication

| Method | Path under `/api` | Controller and behavior |
| --- | --- | --- |
| GET | `/health` | Inline in `routes/index.ts`, returns success and `ok`. |
| GET | `/public/campaigns/:slug` | `publicCampaign.getCampaign`, resolve active campaign and serialize dates, day flags, venue, schedule and payment settings. |
| GET | `/public/campaigns/:slug/slots` | `publicCampaign.getSlots`, query `date`, virtual grid from active appointments and blocks. |
| POST | `/public/campaigns/:slug/appointments` | `publicAppointment.submitAppointment`, validate public booking and return ID, date, time, slot and booking state. |
| GET | `/public/shop/products` | `publicShop.listProducts`, page/limit, search, category slug, discounted price range and in-stock input. |
| GET | `/public/shop/products/:slug` | `publicShop.getProductBySlug`, enabled item and up to four related enabled products. |
| GET | `/public/shop/categories` | `publicShop.listCategories`, list active categories. |
| GET | `/public/shop/payment-info` | `publicShop.getPaymentInfo`, bKash instructions and delivery fee. May upsert shop settings. |
| POST | `/admin/auth/login` | `auth.login`, rate-limited, set refresh cookie and return admin plus access token. |
| POST | `/admin/auth/refresh` | `auth.refresh`, rotate refresh cookie and issue access token. |
| POST | `/admin/auth/logout` | `auth.logout`, revoke refresh token if present and clear cookie. |
| GET | `/admin/auth/me` | `auth.me`, admin middleware and active-admin lookup. SPA wrapper is unused. |

Router files are `public/campaign.routes.ts`, `public/appointment.routes.ts`, `public/shop.routes.ts`, and `admin/auth.routes.ts`.

#### Admin campaign

All use admin middleware. Slug routes resolve an active `Campaign`. Controllers are in `adminDashboard`, `adminSlot`, and `adminAppointment`. Routes are mounted by `admin/campaign.routes.ts` with the nested `dashboard.routes.ts`, `slot.routes.ts` and `appointment.routes.ts`.

| Method | Suffix under `/api/admin/campaigns` | Handler and behavior |
| --- | --- | --- |
| GET | `/` | `adminDashboard.listCampaigns`, small list of active campaign summaries. |
| PATCH | `/:slug/config` | `adminSlot.updateConfig`, max daily slots, slot duration and registration timestamps. |
| PATCH | `/:slug/day-status` | `adminSlot.updateDayStatus`, set open/closed for a configured date. |
| GET | `/:slug/dashboard/stats` | `adminDashboard.getStats`, campaign appointment and availability metrics. |
| GET | `/:slug/slots` | `adminSlot.getSlots`, query date, computed grid with block reason. |
| PATCH | `/:slug/slots/block` | `adminSlot.block`, upsert block with slot, reason and operator ID. |
| PATCH | `/:slug/slots/unblock` | `adminSlot.unblock`, remove block by campaign/date/slot. |
| GET | `/:slug/appointments` | `adminAppointment.list`, page, limit, search, date, booking state, payment state and sort by creation/date/guardian/state. |
| POST | `/:slug/appointments` | `adminAppointment.create`, walk-in creation with campaign/slot checks. |
| GET | `/:slug/appointments/export` | `adminAppointment.exportAppointments`, CSV or XLSX with campaign, date and booking-state filter applied. |
| GET | `/:slug/appointments/:id` | `adminAppointment.getById`, appointment detail. |
| PATCH | `/:slug/appointments/:id/status` | `adminAppointment.updateStatus`, permitted booking transition. |
| PATCH | `/:slug/appointments/:id/notes` | `adminAppointment.updateNotes`, notes edit. |
| PATCH | `/:slug/appointments/:id/verify-payment` | `adminAppointment.verifyPaymentHandler`, verify and confirm. |
| PATCH | `/:slug/appointments/:id/reject-payment` | `adminAppointment.rejectPaymentHandler`, reject with optional reason and cancel. |
| GET | `/:slug/appointments/:id/ticket.pdf` | `adminAppointment.getTicketPdf`, PDF using the record and resolved campaign. |
| DELETE | `/:slug/appointments/:id` | `adminAppointment.remove`, hard delete. |

#### Admin shop

All are registered in `admin/shop.routes.ts` behind admin middleware.

| Method | Suffix under `/api/admin/shop` | Handler and behavior |
| --- | --- | --- |
| GET | `/products` | `adminProduct.list`, paginated search/filter by category ID, includes disabled. |
| POST | `/products` | `adminProduct.create`, new product, generated/supplied slug, images and optional variants. |
| GET | `/products/:id` | `adminProduct.getById`, dedicated product detail. |
| PATCH | `/products/:id` | `adminProduct.update`, partial edit and Cloudinary cleanup when asset IDs change. |
| DELETE | `/products/:id` | `adminProduct.remove`, hard delete and best-effort Cloudinary cleanup. |
| POST | `/products/upload-image` | `adminProduct.uploadImage`, multipart `image`, return URL and public ID. |
| DELETE | `/products/upload-image` | `adminProduct.removeUploadedImage`, accepts public ID as query input for cleanup. |
| GET | `/categories` | `adminCategory.list`, all categories, alphabetical. |
| POST | `/categories` | `adminCategory.create`, create with optional slug or active flag. |
| PATCH | `/categories/:id` | `adminCategory.update`, partial category update. |
| DELETE | `/categories/:id` | `adminCategory.remove`, hard delete. |
| GET | `/orders` | `adminShopOrder.list`, order and payment filters, search and pagination. |
| GET | `/orders/:id` | `adminShopOrder.getById`, dedicated order detail. |
| PATCH | `/orders/:id/status` | `adminShopOrder.updateStatus`, status and history update, with stock restoration on cancellation. |
| PATCH | `/orders/:id/verify-payment` | `adminShopOrder.verifyPayment`, approve and stamp verification. |
| PATCH | `/orders/:id/reject-payment` | `adminShopOrder.rejectPayment`, cancel, restore stock, stamp rejection. |
| GET | `/orders/:id/invoice.pdf` | `adminShopOrder.getInvoicePdf`, load order and customer and generate PDF. |
| GET | `/customers` | `adminCustomer.list`, paginated search and lean customer records, password hash excluded. |
| GET | `/customers/:id` | `adminCustomer.getById`, customer, total orders, verified spend and recent orders. |
| GET | `/settings` | `adminShopSettings.getSettings`, load or initialize fee document. |
| PATCH | `/settings` | `adminShopSettings.updateSettings`, nonnegative numeric fee input, disputed persistence in A7. |
| GET | `/dashboard/stats` | `adminShopDashboard.getStats`, shop and sales aggregates. |

#### Customer

`customer/index.ts` mounts `auth.routes.ts`, `cart.routes.ts` and `order.routes.ts`. Customer guard protects cart and orders and the indicated auth endpoints.

| Method | Suffix under `/api/customer` | Handler and behavior |
| --- | --- | --- |
| POST | `/auth/register` | `customerAuth.register`, rate-limited, create account and sign in. |
| POST | `/auth/login` | `customerAuth.login`, rate-limited, issue session. |
| POST | `/auth/refresh` | `customerAuth.refresh`, rotate refresh token through cookie. |
| POST | `/auth/logout` | `customerAuth.logout`, clear cookie and revoke refresh token. |
| GET | `/auth/me` | `customerAuth.me`, guarded active profile read. |
| PATCH | `/auth/profile` | `customerAuth.updateProfile`, guarded edit of name/phone/address/district. |
| GET | `/cart` | `cart.getCart`, find/create cart and read current prices, stock and delivery. |
| POST | `/cart/items` | `cart.addItem`, add or increment queried product/variant. |
| PATCH | `/cart/items` | `cart.updateItem`, replace quantity for product/variant. |
| DELETE | `/cart/items` | `cart.removeItem`, remove by product/variant supplied in body. |
| POST | `/orders` | `order.checkout`, rate-limited, validate cart and shipping/payment claim, create order. |
| GET | `/orders` | `order.listMyOrders`, paged owner history newest first. |
| GET | `/orders/:id` | `order.getMyOrder`, owner-scoped detail. |
| PATCH | `/orders/:id/cancel` | `order.cancelMyOrder`, owner’s Pending order only, restore stock. |
| GET | `/orders/:id/invoice.pdf` | `order.getMyInvoicePdf`, owner and verified-payment checks, then PDF. |

### Services, validators and helpers

All service filenames below are relative to `server/src/services/`. The endpoint table and workflow section identify their callers.

| Service files | Responsibilities and dependencies |
| --- | --- |
| `auth.service.ts`, `customerAuth.service.ts` | Credentials, account projection, JWT issuance/verification, refresh rotation, revocation, and customer registration/profile updates. Use separate identity/refresh models and shared password/token utilities. |
| `campaign.service.ts`, `slot.service.ts`, `slotAdmin.service.ts` | Active campaign lookup and public wire shape, registration/day/slot validation, Dhaka-time schedule calculation, virtual availability, blocks, day status, capacity and config changes. |
| `appointment.service.ts`, `payment.service.ts`, `dashboard.service.ts` | Book and stamp consent/payment, map duplicate keys, CRUD subset and transitions, manual verification/rejection, campaign appointment aggregates and per-day slot counts. |
| `product.service.ts`, `category.service.ts`, `cart.service.ts`, `shopSettings.service.ts` | Catalog reads/writes, slug generation, stock/pricing helpers, image cleanup, authenticated cart line projection and global delivery settings. |
| `order.service.ts`, `customerAdmin.service.ts` | Order creation, fallback stock compensation, snapshots, account/admin lists, state and payments, shop KPIs, admin customer directory/detail. |
| `pdf.service.ts`, `export.service.ts` | Buffer-based ticket/invoice generation using Bengali fonts and optional logo. Ticket QR encodes booking ID only. CSV escapes and quotes cells. ExcelJS builds an Appointments sheet, including guardian/pet/contact, scheduling, operations, payment and submission fields. |

`server/src/validators/` holds `auth`, `customerAuth`, `campaign`, `appointment`, `slot`, `shopCatalog`, `cart` and `order` schemas. They cover core enums, required fields, pagination bounds, numeric coercion, dates, statuses, payment reference length and literal attestations. Shop settings and customer-admin list validation are inline in the respective controllers. Phone normalization strips separators and Bangladesh country prefixes, and validation enforces the local mobile pattern. `config/timezone.ts` handles UTC+6 conversion. `utils/pagination.ts` shares page metadata, `utils/slug.ts` supplies ASCII slugification with a deterministic fallback, and `utils/logger.ts` handles operational logs. `src/lib/api/types.ts` duplicates API DTO shapes on the browser side.

### Complete persisted model inventory

All models are under `server/src/models/` and use Mongoose default document IDs and timestamps. Referenced ObjectIds express application relationships. The services determine how referenced records are checked, deleted or kept. There is no separately persisted slot or pet record.

| Model file | Fields, links and indexes |
| --- | --- |
| `Admin.model.ts` | `name`, unique normalized `email`, `passwordHash`, `role` (`admin` default or `superadmin`), `isActive`. Referred to by admin sessions, slot blocks and both payment verification records. |
| `RefreshToken.model.ts` | `adminId` ref/index, unique `tokenHash`, optional `userAgent`, `expiresAt` TTL index, nullable `revokedAt`. Many tokens per admin. |
| `Customer.model.ts` | `name`, unique normalized `email`, optional `phone`, `passwordHash`, `address`, `district`, `isActive`. Orders, cart and customer sessions reference the account. |
| `CustomerRefreshToken.model.ts` | `customerId` ref/index, unique `tokenHash`, optional `userAgent`, `expiresAt` TTL index, nullable `revokedAt`. Many tokens per customer. |
| `Campaign.model.ts` | Unique `slug`, `title`, `sponsor`, `organizer`, `venue`, `venueMapQuery`, `dates[]`, `dailyStartTime`, `slotDurationMinutes`, `maxSlotsPerDay`, `dayStatus` date map, `registrationOpensAt`, `registrationClosesAt`, `slotDurationLocked`, `isActive`. Parent of appointments and slot blocks. |
| `Appointment.model.ts` | `campaignId` ref. Guardian `guardianName`, `mobileNumber`, optional `alternateMobileNumber`, `email`. Pet `petName`, `animalType[]`, optional `breed`, `gender`, `age`, `weight`, `colorMarkings`, `previousVaccinationInfo`, `currentHealthStatus`. Intake `hearAboutCampaign`, `consentAcknowledged`, `consentTextVersion`. Slot `appointmentDate`, `appointmentTime` snapshot, `slotNumber`. Operations `bookingStatus`, `notes`, `source`, `isActive`. Payment `paymentMethod`, `paymentAmount`, `paymentReference`, `paymentConfirmedByUser`, `paymentStatus`, optional `verifiedBy` admin ref, `verifiedAt`, `paymentRejectionReason`. Partial unique indexes for active campaign/date/slot, campaign/mobile/pet, and campaign/payment reference. Pet and payment comparison use case-insensitive collation. Reference index excludes legacy rows missing that field. Extra campaign/date, campaign/booking-state, campaign/payment-state and text indexes. |
| `SlotBlock.model.ts` | `campaignId` ref, `date`, `slotNumber`, `reason`, `blockedByAdminId` ref. Unique campaign/date/slot. The document’s existence represents a block. |
| `Category.model.ts` | `name`, unique normalized `slug`, `isActive`. Optional category ref from each product. |
| `Product.model.ts` | `name`, unique normalized `slug`, `description`, optional `categoryId`, `images[]`, `imagePublicIds[]`, `hasVariants`, optional base `priceRegular`, `priceDiscounted` and `stock`, `variants[]` of `{ _id, label, priceRegular, priceDiscounted, stock }`, `isEnabled`. Text index on name/description, category and enabled indexes. |
| `Cart.model.ts` | Unique `customerId` ref, embedded `items[]` with `productId` ref, nullable `variantId`, `quantity`. One cart per customer. Prices and delivery are read from current catalog/settings. |
| `Order.model.ts` | Unique `orderNumber`, `customerId` ref. Items snapshot `productId`, `name`, `image`, `variantLabel`, `unitPriceRegular`, `unitPriceDiscounted`, `quantity`, `lineTotal`. Shipping `shippingName`, `shippingPhone`, `shippingAddress`, `shippingDistrict`, `notes`. Amounts `subtotal`, `deliveryCharge`, `total`. Lifecycle `orderStatus`, `statusHistory[]` of `{ status, at, changedBy }`, `isActive`. Payment `paymentMethod`, `paymentAmount`, `paymentReference`, `paymentConfirmedByUser`, `paymentStatus`, optional `verifiedBy` admin ref, `verifiedAt`, `paymentRejectionReason`. Case-insensitive partial unique active payment reference, customer/created-at, order-state and payment-state indexes. |
| `ShopSettings.model.ts` | `deliveryChargeBdt`, default 60. Application treats it as a singleton through an empty-filter upsert. Schema has no singleton key. |

`config/db.ts` connects using `MONGODB_URI`, sets strictQuery and awaits initialization on the 12 models. No versioned migration runner is declared. The partial appointment index carries explicit compatibility for records predating payment reference. The presence or state of matching indexes in deployed MongoDB was outside scope.

### Integrations and configuration boundaries

| Dependency | Source integration | Verification |
| --- | --- | --- |
| bKash | Manual Send Money outside the application. Merchant number comes from `BKASH_MERCHANT_NUMBER` with empty fallback. Both payment forms use bundled `public/bkash.png`, and operations store a user-entered reference and checkbox. Campaign server fee is 70 BDT. Shop payable amount is the current computed total. | Submission and verification code traced. QR destination and merchant settings unverified. No gateway calls, payment callbacks, reconciliation feed or refund events found. |
| SMTP | `server/src/notifications/`: appointment provider interface and real/no-op selection, payment-confirmed ticket attachment, and separate order helpers with verified invoice attachment. Uses mail host/port/user/pass/from configuration. Generic appointment status change in the real provider sends nothing. | Calls and fallback verified in source. Delivery, template rendering and attachments across a live deployment unverified. |
| Cloudinary | `middlewares/upload.ts`, `utils/cloudinary.ts`, `product.service.ts`. JPEG/PNG/WebP MIME check, 4 MB single-file in-memory upload to the product image folder, secure URL and public ID, deletion best effort. Names for Cloudinary cloud/API key/API secret are optional until upload. | Source and mocked test coverage identified. Credential validity, upload delivery and actual cleanup unverified. |
| PDF and export | PDFKit with bundled `server/assets/fonts/NotoSansBengali-*.ttf`, independent logo, ticket QR via qrcode, spreadsheets via ExcelJS and CSV formatter. | Code traced. Rendered files, fonts and packaging in hosted deployment unverified. |
| Web assets and contact | Google Fonts, Google Maps iframe on homepage and campaign venue, Unsplash imagery, Facebook and WhatsApp links, external seed product images, and bundled images. There is no automated messaging through these links. | References inspected. Availability and destination behavior unverified. |
| Vercel and MongoDB | Separate frontend and API build configuration, Node/Express serverless entry and external MongoDB URI. | Deployment definitions inspected. Live service state and data unverified. |

`server/src/config/env.ts` also defines operational settings for `NODE_ENV`, `PORT`, `FRONTEND_URL`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_EXPIRES_IN_DAYS`, optional `COOKIE_DOMAIN` and optional admin seed fields. The server validates config at module import. `README.md` is Lovable scaffold documentation and omits the backend, split deployment, seed lifecycle and integration prerequisites.

## 6. Feature completion audit

**Fully implemented** means the stated feature has a connected path in source for its intended scope. **Partially implemented** means part of the feature is wired but a significant step, scope or consistency guarantee is missing. **Frontend only** means a visible or compiled UI has no matching operational implementation. **Backend only** means a reachable API or callable server capability has no active frontend caller. **Broken** means source shows a contradictory contract, missing enforcement, or deterministic invalid branch for the stated feature. **Unverified** means deployment, provider, stored state, or another runtime dependency prevents a source conclusion. A narrower capability can be complete while the broader lifecycle is partial.

| Public and campaign features | Classification | Implementation evidence |
| --- | --- | --- |
| Homepage presentation, clinic hours, about, doctors and testimonials | Fully implemented | `Index.tsx` and static sections, content assets and shared hours modules. These are informational renderings. |
| Homepage general clinic booking | Frontend only | `BookingSection.tsx:53` handles submit locally and never reaches an appointment API. |
| Services content and alternate vets section | Frontend only | `ServicesSection.tsx` and `VetsSection.tsx` remain in source outside the active page composition. |
| Footer navigation completeness | Partially implemented | `Footer.tsx` renders hash anchors, including placeholder social hrefs and missing targets. |
| Campaign landing, schedule, content, FAQ and venue | Fully implemented | `CampaignLanding.tsx` → public campaign GET and slots GET → `Campaign`, `Appointment`, `SlotBlock`. Scope is the registered frontend slug. |
| Public campaign registration | Partially implemented | Six-step form, server create and persistence are wired in code. The compiled gate hides form and CTA, while server checks use separate campaign time/day settings. |
| Booking allocation and duplicate guards | Fully implemented | Shared appointment service and active partial indexes cover same-slot and duplicate applicant/pet/reference checks for individual appointment creation. Cross-collection block/booking races are separate. |
| Campaign fee claim and payment verification/rejection | Partially implemented | bKash attestation, payment admin actions, DB fields and notifications exist. Manual transitions and multi-write state changes can strand records. |
| Appointment ticket PDF download | Fully implemented | Verified-only admin control → ticket route → PDFKit with stored appointment and campaign data. Endpoint-level verification gap in A15. |
| Ticket scan prompt | Frontend only | The generated document presents a scan prompt and a QR carrying a booking identifier. There is no scan/view resolver or check-in workflow. |
| Campaign directory and selection | Fully implemented | `AdminCampaignContext.tsx` → `GET /admin/campaigns` → active campaign summaries and sidebar selection. |
| Campaign creation and default setup | Backend only | `seedCampaign.ts` upserts the fixture. No campaign creation screen or HTTP CRUD exists. |
| Walk-in entry | Backend only | Campaign admin POST → public-derived schema and `createAppointment` with `admin-walkin` source. Supplied status is ignored. |
| Appointment list, filters, detail display, notes and delete | Fully implemented | Appointments page and dialog → list, notes and delete routes. Dialog uses the selected row. This classification covers the nominal admin path. |
| Dedicated appointment detail API | Backend only | `adminAppointments.api.ts:getAppointment` is defined without a caller. |
| Booking lifecycle and reopening | Partially implemented | Admin dialog and service implement transitions. Status changes can diverge from payment, and reopening does not recheck blocks or live scheduling gates. |
| Slot/day operations and maximum capacity | Fully implemented | `AdminSlots.tsx` → slot/day/config endpoints → `SlotBlock`/`Campaign`, with capacity guard against existing active appointments. Validation and concurrent edit gaps in A13. |
| Registration window and duration config editing | Backend only | Config PATCH and duration-lock guard exist. The current admin form sends maximum capacity only. |
| Campaign dashboard | Fully implemented | `AdminDashboard.tsx` → campaign stats → appointment counts and virtual slot composition. Measures operational counts with the scope in §3. |
| CSV/XLSX exports and filter parity | Partially implemented | Campaign/date/booking filters and file generation are wired. Search/payment filter parity is missing. |
| Campaign email delivery | Unverified | Booking and payment events call an SMTP/no-op provider in code. SMTP configuration, delivery and actual database state were outside scope. |

| Commerce and account features | Classification | Implementation evidence |
| --- | --- | --- |
| Featured product display, catalog search and category browse | Fully implemented | Home fetches first three newest enabled items. Shop supports live text/category search. Grid is limited to the first 24. |
| Product details, related products, price/variant presentation | Fully implemented | `ProductDetail.tsx` / `ProductCard.tsx` → shop catalog GET → enabled product and related records, visual stock and pricing. |
| Catalog pagination and advanced filters on the customer UI | Backend only | Public GET exposes page, limit, price range and stock flag. Shop renders no pager/price/stock controls. Combined price and stock conditions have the defect in A11. |
| Customer registration, login, refresh, logout | Fully implemented | Auth pages/providers → auth endpoints → customer and refresh rows. Intended nominal flow is wired. Account boundaries and cache isolation are separate findings. |
| Customer own profile view and edit | Fully implemented | Session payload provides name/email/phone/address/district. PATCH updates the editable subset. Shipping defaults reuse those fields. |
| Customer profile `GET /me` | Backend only | Active-customer endpoint exists. The context bootstraps from refresh payload. |
| Shared account and storefront cart | Fully implemented | Both routes render `CartContent` over four customer cart methods and current product/settings view. Stock is rechecked at checkout. |
| Cart stock integrity and durable variant selection | Partially implemented | Current stock is validated at checkout, but concurrent cart mutations, lost variants and line identity have limitations in A4–A5. |
| Checkout, shipping and manual bKash payment | Partially implemented | Checkout is wired through order creation, pricing, stock and shipping snapshots. Cart/stock/payment effects are non-transactional, and missing merchant configuration leaves visual/submit ambiguity. |
| Order confirmation | Partially implemented | Confirmation queries owned order and can show its number. It presents success even when the specific lookup fails. |
| Account overview | Partially implemented | Server total order count is complete for the query. Pending, delivered and verified spend only use the first 50. |
| Owned order list, detail, timeline and invoice entry | Fully implemented | `AccountOrders` and `AccountOrderDetail` use owner-filtered endpoints. Verified invoice policy is enforced on the customer route. UI lists the first 50 without pagination. |
| Customer cancellation of pending order | Partially implemented | UI and API are wired, but cancellation and stock restoration lack atomicity and payment/refund handling. |
| Admin product basics and category CRUD | Fully implemented | Admin pages → shop routes → `Product` and `Category`. This covers supported fields and ordinary reads/writes. Variant edit stability and category-reference integrity are separate findings. |
| Admin standalone product/order detail and extra filters | Backend only | Dedicated product and order GET helpers are unused. Product category ID and order payment status filters are API-only. |
| Category activation and custom slugs | Backend only | Category service accepts `isActive` and slug. Admin category editor submits name only. |
| Image upload, preview and cleanup | Partially implemented | UI and Cloudinary handlers, backing IDs and cleanup are wired. Abandoned edits and mixed image types can break cleanup assumptions. |
| Inventory tracking | Partially implemented | Stocks at product and variant level, conditional decrement, restoration and low-stock metrics exist. No movement/reservation/adjustment ledger and no atomic orchestration. |
| Shop order management and fulfillment states | Partially implemented | Admin list, detail, status, verification and rejection are connected. Fulfillment changes state/history only, with no courier or refund workflow and no firm paid-before-fulfillment invariant. |
| Admin and customer invoice generation | Fully implemented | Both services generate PDF using order snapshot/customer; customer requires verified payment. Admin only hides the button on unverified payments. |
| Admin customer list and search | Fully implemented | Admin list uses paginated `Customer` filters and renders contact columns. Only first 50 are accessible in the UI. |
| Admin customer View and profile access | Broken | List controller sends `_id`; frontend expects `id` for its modal and query. The profile endpoint and aggregation exist. |
| Global delivery fee read and calculation | Fully implemented | `ShopSettings` get-or-create drives cart totals, order snapshots and payment info. |
| Global delivery fee save | Broken | Client, route and model are wired. Backend writes the fee via both `$set` and `$setOnInsert` in the same update document. The MongoDB error was not observed in this read-only audit. |
| Shop admin dashboard | Fully implemented | Dashboard endpoint aggregates catalog, orders, payment amounts and new customers. Metrics have the business definitions in §3. |

| Cross-cutting or operational capability | Classification | Implementation evidence |
| --- | --- | --- |
| Admin login, refresh, logout | Fully implemented | UI and session endpoints → `Admin` and `RefreshToken`. Auth token isolation is separately broken. |
| Admin self profile lookup | Backend only | Auth `GET /me` and `fetchMe` exist. UI restores through refresh. |
| Customer/admin access separation | Broken | Shared JWT secret and admin signature-only validation without admin identity/role assertion. |
| Admin role-based permissions | Backend only | Role schema and unused guard helper exist. No route mounts a role restriction or filters menu by role. |
| Campaign-scoped appointment actions | Broken | Route resolves campaign but appointment ID handlers do not include it in their queries. |
| Admin account provisioning | Backend only | `seedAdmin.ts` creates a superadmin if email is absent. |
| Seed shop fixture | Backend only | `seedShopProducts.ts` upserts an accessories category and three fixture products with external images. |
| Live SMTP, Cloudinary, Vercel, deployed MongoDB, and external content | Unverified | Source wiring/config contracts and selected mocked tests exist. No live providers, deployment or records were queried. |

### Capabilities absent from discovered routes and models

No implementation was found for reset/change password, email verification, MFA, social login, staff permission administration, account merging, pet profiles or medical records, clinic appointment management outside campaigns, recurring scheduling, public ticket lookup, automated payment capture/refunds, reconciliation, courier/tracking, coupons, product reviews, multi-location inventory, stock movements, or a combined clinic/shop customer record. This list identifies architectural limits of the current codebase.

## 7. Existing issues and architecture implications

Table references are project-relative. Impact describes consequences supported by source or explicitly identified conditions. No live reproduction was performed.

| ID | Finding and evidence | Effect |
| --- | --- | --- |
| A1 | **Admin auth trust boundary.** `server/src/services/auth.service.ts:85` verifies the signature and casts the result without validating admin claims or loading an admin. Customer JWT issuance shares the secret in `customerAuth.service.ts`. `requireAuth.ts` trusts that result, both admin routers mount it, and `requireRole.ts` has no route callers. Customer verification checks its customer type independently. | Admin campaign and shop routes do not enforce the intended customer/admin boundary. Individual handlers with additional lookups can still reject a request. The two stored admin roles carry no differentiated effective access. |
| A2 | **Appointment scope.** `adminAppointment.controller.ts` resolves a campaign on the route but appointment detail, notes, status, payment, PDF and delete look up the record by ID only. List/create/export use the campaign ID. | Selected campaign and targeted record can differ, and PDF can combine one campaign’s details with another campaign’s booking. |
| A3 | **Payment and fulfillment state coupling.** `AppointmentDetailDialog.tsx`, `ShopOrderDetailDialog.tsx`, `appointment.service.ts`, `payment.service.ts`, and `order.service.ts` allow manual confirmation/approval separately from verification. Verify/reject writes status first and payment fields second, without a transaction or a conditional write against the original state. A manually confirmed appointment or approved order cannot take a second identical state transition when later verified. Reopening a rejected booking restores Pending booking state while payment stays Rejected. | Incomplete or competing writes can leave records unreconciled. Orders can progress with unresolved payment. Cancelled verified orders can remain in verified revenue and invoice eligibility. No automatic refund is recorded. |
| A4 | **Checkout and cancellation consistency.** `order.service.ts` decrements per line, manually compensates selected failure points, creates the order, clears the cart and calls notifications in sequence. Cancellation restores stock before the order save. Customer cancellation performs a separate Pending check before calling the common transition. `cart.service.ts` reads items, mutates an in-memory array and writes the entire array. | No end-to-end transaction, idempotency key, or compare-and-set protects the full workflow. Concurrent cart changes can be overwritten. Partial failures can leave order/cart/stock disagreement. Concurrent cancellation or rejection can attempt to restore stock more than once. Pending orders reserve stock until a manual/customer outcome, with no expiry. |
| A5 | **Variant and inventory identity.** `product.service.ts:decrementStock` matches variant ID and stock through separate array predicates. `ProductFormDialog.tsx` sends variant replacements without their existing IDs. `Order.model.ts` snapshots variant labels without IDs, and `order.service.ts:restoreStockForOrder` looks up the current product and label and falls back to base stock. `cart.service.ts` silently omits missing variant/product data. | Variant stock predicates do not explicitly bind all conditions to the same array element. Routine variant edits can orphan cart selections. Renamed, duplicate or deleted variants and deleted products can make historical inventory reversal inaccurate. Product edit also risks overwriting stock with previously loaded quantities. |
| A6 | **Customer detail contract.** `customerAdmin.service.ts:listCustomersAdmin` returns lean Mongo summaries with `_id`. `adminShop.api.ts` casts them to `CustomerUser` with `id`. `AdminCustomers.tsx:71` sets selection from `c.id`. | Names/contacts can render while View never activates the detail query or dialog. |
| A7 | **Delivery fee persistence.** `adminShopSettings.controller.ts` supplies `deliveryChargeBdt`. `shopSettings.service.ts:16` updates it in both `$set` and `$setOnInsert`. The unkeyed singleton upsert is also vulnerable to duplicate initialization under competing inserts. | The save payload is structurally conflicting and expected to fail in MongoDB. The source provides no guarantee of one settings row. Reads of payment info, cart and settings can create data. |
| A8 | **General booking mock.** `BookingSection.tsx:53` logs the full user-supplied form and shows a browser alert. The preferred times are hardcoded and differ from the sourced clinic hours. | The visible success message has no durable request or staff notification. The form places contact data in browser console output. |
| A9 | **Appointment export differs from list.** `AdminAppointments.tsx:55` passes booking state and date. Payment state and search remain on the list only. `appointment.validators.ts:exportQuerySchema` accepts payment status, but `adminAppointment.controller.ts:exportAppointments` ignores it. | Staff can download a broader set of appointment records than their filtered list implies. The export buffers the full matched set in memory without pagination. |
| A10 | **Private query cache and error states.** `App.tsx` owns a single QueryClient. `Header.tsx`, `CartContent.tsx`, and account pages key cart and history without customer ID. Both auth contexts leave caches intact on login/logout. Checkout does not invalidate the cart or order lists, and cancellation invalidates only the orders list. Several pages show empty or loading state after an API error, including account lists/overview/detail, slot console and admin dashboards. | A same-tab account change can initially render a previous session’s cached private data while queries refetch. Header or account totals can briefly be stale after mutations. Errors can look like loading or zero results. Backend customer order ownership checks still run on network requests. |
| A11 | **Catalog and list constraints.** `product.service.ts` extends one `$or` when both price range and stock filter are supplied, allowing either predicate. `shopCatalog.validators.ts` uses generic Zod boolean coercion for the string query input. Category filter resolves a matching slug regardless of status, and category delete does not check product references. `Shop.tsx`, `AdminProducts.tsx`, `AdminCustomers.tsx` and account lists only show their first page. | Some filter combinations give broader matches, a serialized false flag is ambiguous, deleted categories can orphan product refs, and larger catalogs/history become inaccessible from the associated list UI. |
| A12 | **Image lifecycle.** `ProductFormDialog.tsx` pairs saved URL/ID arrays by index while blank IDs are filtered at save and the model treats public IDs as an asset set. `ProductImageUpload.tsx` starts parallel uploads and each completion appends to its captured image list. It cleans up explicit draft removal, with no comprehensive rollback when an edit closes or fails. `adminProduct.controller.ts:removeUploadedImage` accepts the supplied public ID and does not check draft ownership or existing references. | Multi-file selections can overwrite earlier upload results. Mixed external and uploaded images can associate the wrong ID. Draft files can remain orphaned and configured account assets can be deleted without a product-association check. Cleanup failures are logged and swallowed. |
| A13 | **Schedule policy and concurrency.** `appointment.service.ts` checks blocks before inserting. `slotAdmin.service.ts` checks bookings before upserting a separate block. Slot reads, block and unblock validate date shape and positive number but do not consistently require a configured date and valid slot range. Config validation lacks a date-order check and upper bound. `computeSlotTime` wraps hour at midnight without advancing the supplied date. `AdminSlots.tsx` can retain the selected date when changing campaigns. | Cross-collection block/booking and config changes can race. Invalid or out-of-range admin records and misleading availability counts can occur. Unbounded grid size and midnight wrap affect larger schedules. Closing a day prevents new public submissions but does not alter existing bookings or raw slot capacity. |
| A14 | **Session lifecycle and validation.** Bearer middleware validates tokens without a fresh active-account check on most requests. Refresh rotation checks then saves as separate DB operations, and browser refresh coalescing is module-local. Some HTTP endpoints pass raw IDs to Mongoose, and most duplicate key or cast errors fall through to generic 500. `customerAuth.service.ts:updateProfile` filters by ID only. | Logout and inactive account changes can leave valid access tokens usable until expiry. Concurrent refresh attempts can invalidate sessions or overlap. Client input errors lack consistently shaped responses. |
| A15 | **Document, message and payment UX mismatch.** Public campaign success calls a Pending request “confirmed”. Order confirmation asserts email was sent even if order GET or delivery fails. Admin PDF handlers lack a verified-state guard whereas the UI only offers the controls for verified records. Ticket QR has no validation route. Both payment screens use a static QR while the displayed number is runtime supplied. | User messaging can outrun server state. Staff can generate nominal confirmation documents for unverified records through the API. Merchant instructions and QR can drift if changed independently. |
| A16 | **Configuration, operations and reporting.** The same campaign slug appears in a CTA, frontend registry and seed. Fee copy is repeated across UI and server. Clinic hours have multiple literals, marketing/testimonial content is static, and site links contain placeholders. Critical lifecycle rules are duplicated in browser dialogs and backend services. `order.service.ts` uses JS numbers for money, a UTC date plus random order-number suffix, and counts verified totals without refund events, period filters or accounting reconciliation. | Content and rules can drift, and reports have limited financial meaning. No schema migration workflow, persistent job/outbox, distributed limiter or centralized audit log was found. SMTP calls are awaited inline and swallow provider errors. As deployed on a split origin, cookie behavior depends on actual same-site domains, CORS and cookie settings. |

### Existing foundations for extension planning

| Existing code | Reusable scope and conditions |
| --- | --- |
| `src/components/ui/`, `src/components/admin/`, `AccountLayout.tsx`, `AdminLayout.tsx` | Responsive layouts, fields, tables, dialogs, navigation, stat/empty cards, loading and toast patterns. |
| `src/lib/api/client.ts`, `customerClient.ts`, API wrappers/types, React Query | Typed request/response patterns, retry and file downloads, along with query invalidation conventions. Authorization and user-scoped caching are existing boundary issues. |
| `slot.service.ts`, `campaign.service.ts`, `SlotGrid.tsx`, timezone and date formatting | Virtual capacity model, Dhaka display and slot grid primitives for the existing campaign domain. |
| `appointment.service.ts`, `order.service.ts`, `product.service.ts`, `cart.service.ts` | Existing validation and transition patterns, snapshots, price resolution and stock operations. The correctness limits above are material when reusing mutations. |
| Models and validators | Existing identity, shop, campaign and consent field contracts, partial unique index strategy, separate refresh tables and shared schema conventions. |
| `pdf.service.ts`, `export.service.ts`, `notifications/`, `utils/cloudinary.ts` | Document/CSV/XLSX generation, localized font assets, optional mail and image hosting adapters. Delivery and cleanup are best effort. |
| `server/tests/` | Supertest fixtures, DB index setup, provider mocks, campaign business tests and upload boundary checks. |

## 8. Major system workflows

### 8.1 Campaign setup and capacity

1. `seed:campaign` uses `server/src/scripts/seedCampaign.ts` to upsert the fixture from `scripts/campaigns/rabies-2026.config.ts` by slug. Defaults in the fixture are 2026-07-17 and 2026-07-18, 16:00 Dhaka start, five-minute slots, 50 slots per day and a window ending 2026-07-18. The audit date is later than the seeded window. Actual DB settings can differ.
2. Staff sign in, choose a campaign, and the slot screen fetches public metadata and admin slots. Each requested date expands `Campaign` settings into numbered time slots. An active `Appointment` takes precedence over a `SlotBlock`, then past and available status are derived. Booked appointments and blocks are the durable inputs.
3. Admin block/unblock changes `SlotBlock`. Close/open updates `Campaign.dayStatus`. Capacity save updates `maxSlotsPerDay` subject to occupied-slot guard. Duration edit is locked after the first appointment is saved. Registration and day closure apply to public creation, while the administrator can still enter a qualifying walk-in through the API.

### 8.2 Campaign intake, verification and service delivery

1. Homepage hero opens the registered campaign page. It retrieves active campaign metadata and slot availability. The current static gate shows a closed notice. In the form branch, the user enters guardian, pet and health details, selects a date and slot, acknowledges consent and records the manually sent payment reference and attestation.
2. `publicCampaign.api.ts:submitAppointment` sends the payload to the public POST. Zod normalizes phone, validates enum/status inputs and attestations. `appointment.service.ts` checks date/range, global window, day, past time and blocks, computes start time and creates a Pending appointment with payment Pending Verification, a BDT 70 amount, `isActive: true` and consent version. DB uniqueness distinguishes slot conflict, duplicate pet/guardian and reference conflicts.
3. The service locks slot duration after first creation and attempts a booking-received message. Staff see the appointment and payment reference in the admin queue. Verification moves Pending → Confirmed and then stamps Verified with operator and time. Rejection moves to Cancelled, releases the slot through `isActive: false` and stamps Rejected with optional reason. SMTP can send the appropriate response and attach the verified ticket.
4. Booking state allows Pending → Confirmed or Cancelled, Confirmed → Completed or Cancelled, and Cancelled → Pending. Completed is terminal. Notes, hard deletion, ticket and exports support operation. Appointment records are usable by staff independently of shop customer accounts. A ticket can be shown at the venue. There is no scanning or account-based check-in workflow.

### 8.3 Identity, shopping and checkout

1. `CustomerRegister` and `CustomerLogin` call the customer auth API, receive a JWT plus an HTTP-only refresh cookie, and restore protected routes through the guard. The customer profile supplies shipping defaults. Future requests carry a customer bearer token and are scoped by its subject.
2. The shopper browses active categories and enabled products, chooses a variant/quantity, then invokes cart mutation. The API creates or updates the customer’s `Cart`. View projection joins products, prices each current line, marks availability and adds the current flat fee. `Header`, storefront cart and account cart consume the same projection.
3. Checkout collects shipping and notes, displays bKash QR/merchant and current total, receives reference and attestation, and sends only shipping/payment inputs. The server recomputes price and stock, conditionally decrements each line, saves pending `Order` with immutable display/price/shipping snapshots and status history, clears cart, and invokes order-received mail. If line decrement or order insert fails, code attempts to compensate earlier stock changes.
4. The browser redirects to the order confirmation and reads the owned order to display its number. Order data propagates to account list/detail, admin queue, shop dashboard and admin customer history through their respective reads.

### 8.4 Shop payment verification, fulfillment and cancellation

1. An operator locates an order, examines the submitted bKash reference externally and verifies or rejects it in the detail dialog. Verification moves Pending → Approved, saves Verified and operator/time, then sends an invoice email if SMTP is available. Rejection moves to Cancelled and restores stock, then records Rejected and sends an optional reason.
2. The fulfillment sequence is Pending → Approved → Processing → Shipped → Delivered. Staff can cancel from Pending, Approved or Processing. Shipped can only become Delivered. Delivered and Cancelled are terminal. Each transition appends date/actor/history, which account detail shows.
3. A customer can cancel a Pending order from their list. The service checks ownership, restores stock on cancellation, sets `isActive: false` and appends history. Payment stays in its prior state for generic cancellation. Customer PDF download requires Verified payment; the admin dialog exposes the same button condition. Inventory restoration depends on the current catalog entry for each order item.

### 8.5 Catalog, inventory, customers and reporting

1. Staff create/edit categories and products. Product editor sends name, category, enabled state, prices, stock and image references. Upload calls Cloudinary separately, then a product save records asset IDs/URLs. Catalog and cart reads use enabled state and current price/stock.
2. Product, order and customer activity feeds shop KPIs. Campaign activity feeds its own dashboard and exports. The customer profile endpoint computes its own customer-scoped order count, verified total and recent records from `Order`.
3. Integration points across domains are operator authentication, shared deployment/config, manual bKash instructions, notification patterns, PDF branding and shared building blocks. Records remain linked within their own domains: appointment → campaign and verifying admin; order/cart → commerce customer and products. There is no persisted mapping between the two customer/guardian representations.

## Appendix. Verification record

| Check | Result |
| --- | --- |
| TypeScript, frontend app | Passed `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit --incremental false`. |
| TypeScript, Vite config | Passed the same no-emit invocation for `tsconfig.node.json`. |
| TypeScript, server | Passed `node server/node_modules/typescript/bin/tsc -p server/tsconfig.json --noEmit --incremental false`. |
| Frontend ESLint | 147 files, 2 errors and 10 warnings. Errors are `@typescript-eslint/no-empty-object-type` in `src/components/ui/command.tsx:24` and `src/components/ui/textarea.tsx:5`. Warnings are `react-refresh/only-export-components`. No autofix was used. |
| Existing unit test source | Three files cover Bangladesh phone normalization, CSV cell safety/quoting and mocked Cloudinary utility behavior. |
| Existing integration test source | Nine files cover admin authentication, booking contention/date/closed day, duplicate booking, appointment payment verification/rejection, public campaign/slot reads, day and capacity config, slot blocks, upload validation and image cleanup. |
| Runtime coverage gaps | No checked-in frontend test suite or end-to-end shop/checkout suite found. No executed test evidence for auth domain separation, admin campaign isolation, delivery settings save, cart/order concurrency, variant edits, customer CRM contract, browser session cache, document rendering or deployment. |
| Why DB-backed tests were skipped | `server/tests/setup.ts` starts MongoDB Memory Server, builds indexes and deletes collections’ records between tests, including for the standard unit-test configuration. The read-only audit did not run this setup. |
| Workspace state | Audit document is the only created deliverable. Application files, configuration and database data were left as found. |

