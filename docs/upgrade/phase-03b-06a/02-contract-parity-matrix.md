# Endpoint parity matrix

All 69 routes have representative paired local HTTP evidence. Staff recovery has a paired missing-record outcome plus a SQL-only imported hold test. The 27 matched, 21 intentional and 21 partial classifications describe the specifically exercised contract and known differences. Browser and hosted certification have separate gates.

| ID | Mounted operation | Status | SQL equivalent | HTTP evidence | Remaining work |
| --- | --- | --- | --- | --- | --- |
| API-001 | `GET /api/health` | matched | `Health handler` | phase6a.inventory, phase6a.http | Operational health remains database-independent |
| API-002 | `GET /api/public/campaigns/:slug` | matched | `campaignSchedule.detail` | campaign5.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-003 | `GET /api/public/campaigns/:slug/slots` | matched | `campaignSchedule.availability` | campaign5.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-004 | `POST /api/public/campaigns/:slug/appointments` | intentional | `campaignAppointments.register` | campaign5.parity, phase6a.http | Optional isolated replay header. Current browser stays disabled |
| API-005 | `GET /api/public/shop/products` | partial | `commerceCatalogue.list` | commerce.parity, phase6a.http | Tie-break and complete DTO variant presence differ |
| API-006 | `GET /api/public/shop/products/:slug` | partial | `commerceCatalogue.detail` | commerce.parity, phase6a.http | Related-product ordering and optional fields |
| API-007 | `GET /api/public/shop/categories` | partial | `commerceCatalogue.categories` | commerce.parity, phase6a.http | Review optional fields and order during browser integration |
| API-008 | `GET /api/public/shop/payment-info` | matched | `commerceSettings.read plus configured merchant` | phase6a.http | Merchant configuration requires authorized staging |
| API-009 | `POST /api/admin/auth/login` | intentional | `identity.login` | identity.parity, phase6a.http | SQL issuer and optional staff MFA challenge. Phase 4 enforcement |
| API-010 | `POST /api/admin/auth/refresh` | matched | `identity.refresh` | identity.parity, phase6a.http | Hosted cookie and rollback certification |
| API-011 | `POST /api/admin/auth/logout` | matched | `identity.logout` | identity.parity, phase6a.http | Offline and session restart integrated browser flow |
| API-012 | `GET /api/admin/auth/me` | matched | `identity.authenticate` | identity.parity, phase6a.http | Hosted origins and browser context restoration |
| API-013 | `POST /api/customer/auth/register` | intentional | `identity.registerCustomer` | identity.parity, phase6a.http | Hash limits and new SQL session issuer; approved cutover |
| API-014 | `POST /api/customer/auth/login` | intentional | `identity.login` | identity.parity, phase6a.http | Separate SQL issuer. Fresh customer authentication and client cache reset at cutover |
| API-015 | `POST /api/customer/auth/refresh` | matched | `identity.refresh` | identity.parity, phase6a.http | Hosted cookie and rollback certification |
| API-016 | `POST /api/customer/auth/logout` | matched | `identity.logout` | identity.parity, phase6a.http | Offline and session restart integrated browser flow |
| API-017 | `GET /api/customer/auth/me` | matched | `identity.authenticate` | identity.parity, phase6a.http | Hosted origins and browser context restoration |
| API-018 | `PATCH /api/customer/auth/profile` | matched | `customerCommerce.updateProfile` | commerce.parity, phase6a.http | Private query and browser reload certification |
| API-019 | `GET /api/customer/cart` | intentional | `commerceCart.getWithRecovery` | commerce.parity, phase6a.http | Held flag and opaque quote. Atomic SQL has no published draft |
| API-020 | `POST /api/customer/cart/items` | partial | `commerceCart.add` | commerce.parity, phase6a.http | Optional revision, intentional quote token and invalid field differences |
| API-021 | `PATCH /api/customer/cart/items` | partial | `commerceCart.setQuantity` | commerce.parity, phase6a.http | Additional optional revision remains additive |
| API-022 | `DELETE /api/customer/cart/items` | partial | `commerceCart.remove` | commerce.parity, phase6a.http | Additional optional revision remains additive |
| API-023 | `POST /api/customer/orders` | partial | `commerceCheckout.submit` | sales.parity, phase6a.http | Client quote rollout and SQL durable effect semantics |
| API-024 | `POST /api/customer/orders/checkout/recover` | intentional | `commerceCheckout.recover (owned keyed replay or controlled keyless result)` | phase6a.http | Held returns controlled 409. D14 unresolved record disposition. Never select a prior purchase using keyless request |
| API-025 | `GET /api/customer/orders` | partial | `commerceOrderReads.myOrders` | sales.parity, phase6a.http | Normalize optional old snapshot fields before cutover |
| API-026 | `GET /api/customer/orders/summary` | matched | `commerceOrderReads.mySummary` | sales.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-027 | `GET /api/customer/orders/:id` | partial | `commerceOrderReads.detail` | sales.parity, phase6a.http | 404 cases corrected. Preserve optional snapshot/legacy state fields |
| API-028 | `PATCH /api/customer/orders/:id/cancel` | partial | `commerceOrderWorkflow.cancel` | sales.parity, phase6a.http | Completed repeat behavior intentionally idempotent |
| API-029 | `GET /api/customer/orders/:id/invoice.pdf` | intentional | `shopInvoiceDocuments customer` | phase6a.http | SQL renders stored purchaser contact, blank when absent. Browser print/download follow-up |
| API-030 | `GET /api/admin/shop/products` | partial | `commerceCatalogue.listAdmin` | commerce.parity, phase6a.http | Review nullable historical product fields |
| API-031 | `POST /api/admin/shop/products` | partial | `commerceCatalogue.createProduct` | campaign5.parity, phase6a.http | Preserve exact BDT and new SKU identity. DTO optional fields and historical flags open |
| API-032 | `POST /api/admin/shop/products/upload-image` | intentional | `fileAssets.registerDraft via staged provider` | phase6a.http | Sandbox transport and provenance verification open |
| API-033 | `DELETE /api/admin/shop/products/upload-image` | intentional | `fileAssets.publicDraftId, queue and process` | campaign5.parity, phase6a.http | Uncertain cleanup needs provider evidence and separate review |
| API-034 | `GET /api/admin/shop/products/:id` | partial | `commerceCatalogue.detailAdmin` | phase6a.http | DTO historical variant and image optional fields |
| API-035 | `PATCH /api/admin/shop/products/:id` | intentional | `commerceCatalogue.updateProductCompatible` | phase6a.http | Requires revision for changed image list. Important for image safety |
| API-036 | `DELETE /api/admin/shop/products/:id` | matched | `commerceCatalogue.archiveProduct` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-037 | `GET /api/admin/shop/categories` | matched | `commerceCatalogue.categories` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-038 | `POST /api/admin/shop/categories` | matched | `commerceCatalogue.createCategory` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-039 | `PATCH /api/admin/shop/categories/:id` | matched | `commerceCatalogue.updateCategory` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-040 | `DELETE /api/admin/shop/categories/:id` | matched | `commerceCatalogue.archiveCategory` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-041 | `GET /api/admin/shop/orders` | intentional | `commerceOrderReads.staffOrders (Order or minimal held checkout row)` | sales.parity, phase6a.http | Discriminated held reconciliation items require browser support |
| API-042 | `GET /api/admin/shop/orders/:id` | partial | `commerceOrderReads.staffDetail` | sales.parity, phase6a.http | DTO leak prevention and malformed 404 checked, exact historical shape pending |
| API-043 | `POST /api/admin/shop/orders/:id/recover-checkout` | intentional | `commerceCheckout.recoverForStaff (controlled review of held source attempt)` | phase6a.http | D14 held checkout diagnosis, no automatic repair |
| API-044 | `PATCH /api/admin/shop/orders/:id/status` | partial | `commerceOrderWorkflow.status` | sales.parity, phase6a.http | Review legacy restoration results and notification UX |
| API-045 | `PATCH /api/admin/shop/orders/:id/verify-payment` | partial | `commerceOrderWorkflow.verify` | sales.parity, phase6a.http | Full DTO and D07 reconciliation before cutover |
| API-046 | `PATCH /api/admin/shop/orders/:id/reject-payment` | partial | `commerceOrderWorkflow.reject` | sales.parity, phase6a.http | Full DTO and notification UX open |
| API-047 | `GET /api/admin/shop/orders/:id/invoice.pdf` | intentional | `shopInvoiceDocuments staff` | phase6a.http | Historical purchase contact instead of current profile. Missing legacy fields remain blank |
| API-048 | `GET /api/admin/shop/customers` | matched | `customerCommerce.list` | commerce.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-049 | `GET /api/admin/shop/customers/:id` | partial | `customerCommerce.detail with sales summary` | sales.parity, phase6a.http | Compare exact recent-order DTO depth |
| API-050 | `GET /api/admin/shop/settings` | intentional | `commerceSettings.read` | commerce.parity, phase6a.http | SQL adds settings revision |
| API-051 | `PATCH /api/admin/shop/settings` | intentional | `commerceSettings.update` | commerce.parity, phase6a.http | SQL revision and exact precision retained |
| API-052 | `GET /api/admin/shop/dashboard/stats` | matched | `commerceOrderReads.dashboard` | sales.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-053 | `GET /api/admin/campaigns` | matched | `campaignReads.campaigns active-only wrapper` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-054 | `PATCH /api/admin/campaigns/:slug/config` | intentional | `campaignSchedule.configure with legacy allowlist` | phase6a.http | Explicit open marker and source top-level legacy timestamps may differ |
| API-055 | `PATCH /api/admin/campaigns/:slug/day-status` | matched | `campaignSchedule.dayStatus` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-056 | `GET /api/admin/campaigns/:slug/slots` | matched | `campaignSchedule.availability staff` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-057 | `PATCH /api/admin/campaigns/:slug/slots/block` | matched | `campaignSchedule.block` | campaign5.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-058 | `PATCH /api/admin/campaigns/:slug/slots/unblock` | matched | `campaignSchedule.unblock` | campaign5.parity, phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-059 | `GET /api/admin/campaigns/:slug/dashboard/stats` | intentional | `campaignReads.dashboard` | campaign5.parity, phase6a.http | Additional gross verified fees and dashboard date/hosted review |
| API-060 | `GET /api/admin/campaigns/:slug/appointments/export` | matched | `campaignReads.export` | campaign5.parity, phase6a.http | Buffered large export and hosted memory evidence remain |
| API-061 | `GET /api/admin/campaigns/:slug/appointments` | partial | `campaignReads.list` | campaign5.parity, phase6a.http | Optional history and ticket identity shapes |
| API-062 | `POST /api/admin/campaigns/:slug/appointments` | intentional | `campaignAppointments.walkIn` | campaign5.parity, phase6a.http | Optional replay header. Staff response remains scoped |
| API-063 | `GET /api/admin/campaigns/:slug/appointments/:id` | intentional | `campaignReads.detail` | phase6a.http | Basis for additive authorized reference warning |
| API-064 | `PATCH /api/admin/campaigns/:slug/appointments/:id/status` | intentional | `campaignAppointments.status` | campaign5.parity, phase6a.http | Reject reopening if slot time was changed |
| API-065 | `PATCH /api/admin/campaigns/:slug/appointments/:id/notes` | matched | `campaignAppointments.notes` | phase6a.http | Operational adapter integration, browser certification and cutover gates remain in later phases |
| API-066 | `PATCH /api/admin/campaigns/:slug/appointments/:id/verify-payment` | partial | `campaignAppointments.verify` | campaign5.parity, phase6a.http | Full timestamp and optional message review |
| API-067 | `PATCH /api/admin/campaigns/:slug/appointments/:id/reject-payment` | partial | `campaignAppointments.reject` | campaign5.parity, phase6a.http | Full timestamp and optional message review |
| API-068 | `GET /api/admin/campaigns/:slug/appointments/:id/ticket.pdf` | matched | `campaignReads.ticketPdf` | campaign5.parity, phase6a.http | Hosted rendering and owner D22b remain |
| API-069 | `DELETE /api/admin/campaigns/:slug/appointments/:id` | intentional | `campaignAppointments.archive` | phase6a.http | Historical preservation and retention gate D10/D14 |
