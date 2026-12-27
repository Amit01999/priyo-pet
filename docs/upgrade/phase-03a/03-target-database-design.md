# Target PostgreSQL database design

## Conventions and invariants

**M** migrates existing behavior or enables safe cutover. **F4–F12** are later phase requirements. **O** is optional. The tables below are proposed logical specifications. All use `id uuid PK` unless noted, plus `created_at timestamptz`, `updated_at timestamptz` and `created_by uuid FK actors`. `actors` bootstraps a reserved system identity with a deferred self-FK. System/import actors record unknown provenance explicitly and never impersonate a staff user. Composite joins also enforce the natural unique pair. For immutable tables the timestamps coincide. `deleted_at timestamptz?` applies to erasable or archivable master data and is deliberately absent from financial, audit and movement events. A question mark means nullable. Unmarked fields are required. Restrict referenced delete by default. Session/token rotation and expiring jobs have explicit purge policies. Enum-like `text` columns have value checks. Every FK is indexed unless already a left-prefix of an index. U means unique and I means nonunique. BDT amounts are `numeric(20,2)` for new postings, and integer stock is `bigint` in SKU base units. Costs use `numeric(20,6)`. Source representation exceptions use controlled evidence without rounding balances. The API uses Dhaka local dates for schedules and BDT presentation. Store instants in `timestamptz`. [PostgreSQL exact numeric types](https://www.postgresql.org/docs/18/datatype-numeric.html)

Legacy public IDs are canonical lower-case 24-hex text, unique within the resource namespace. Maintain compatible API shapes via DTOs and the mapping in the [migration plan](06-migration-strategy.md). New CRM resources may expose UUIDs. Optional historical reference failures use null only on explicitly described fields, a preserved legacy value and an exception ID. Such rows stay readable and require review before mutations that need the missing link. Capture immutable labels, money and contact snapshots when a business event requires them. Source archive access is restricted and time-bound by policy.

## Identity and client registry

| Phase and table | Purpose, keys and important columns | Constraints, indexes and lifecycle |
| --- | --- | --- |
| M `actors` | Provenance for staff, customer and service actions. `kind text`, `service_code text?`. | U service code when present. Use composite typed actor references so a staff actor cannot also back a customer account. Account actor keys are unique in each realm. Audit actor survives archival. |
| M `staff_accounts`, `customer_accounts` | Separate credential stores. Both `actor_id FK`, `public_id text`, `email text`, `email_key text`, `password_hash text`, `name text`, `active bool`, `session_generation bigint`. Staff adds `legacy_role text?`. Customer has `phone text?`, `address text?`, `district text?`. | U actor, public ID and normalized email within each table, including prior accounts according to current behavior. Check generation ≥ 0. Staff legacy role allowed values admin/superadmin. Disable/archive revokes sessions. Preserve customer profile and historical purchase rights separately from CRM. |
| M `auth_sessions`, `auth_session_rotations` | Session `realm text`, `staff_id FK?`, `customer_id FK?`, `token_hash text`, `generation bigint`, `version bigint`, `expires_at timestamptz`, `rotated_at timestamptz?`, `revoked_at timestamptz?`, `user_agent text?`. Rotation `session_id FK`, `prior_hash text`, `version bigint`, `rotated_at timestamptz`. | Realm matches exactly one owner. U per-realm token hash and per-session prior version. I owner/revocation and expiry. Check times and nonnegative generations. Expiry checked synchronously, purge later. Retain rotation history to current replay limit. |
| F4 `roles`, `permissions`, `staff_roles`, `role_permissions` | `code text` in catalogues, `label text`. Assignments carry staff/role or role/permission FKs. Role grant adds `revoked_at timestamptz?`, `revoked_by FK actors?`. | U catalogue codes, U active assignment per staff/role, U role/permission. Audit changes, block retirement of assigned required roles, revoke session generation when required. |
| F5 `clients`, `client_contacts`, `client_addresses` | Clients `name text`, `search_name text`, `state text`, `preferred_locale text?`. Contacts `client_id FK`, `kind text`, `value text`, `normalized_value text`, `primary_contact bool`, `verified_at timestamptz?`. Addresses `client_id FK`, `label text?`, `address text`, `district text?`. | I normalized name/contact; U current primary by client/kind. Duplicate phone index across clients is nonunique. Soft-delete stale contact/address records. Start with indexed prefix/phone matching, benchmark multilingual substring indexes before choosing extensions. |
| F5 `customer_client_links`, `identity_reviews` | Link both FKs, `decision_by FK actors`, `source text`, `ended_at timestamptz?`. Review `kind text`, `candidate_client_id FK?`, `candidate_pet_id FK?`, `customer_id FK?`, `campaign_appointment_id FK?`, `evidence jsonb`, `status text`, `resolved_by FK actors?`, `resolved_at timestamptz?`. | U active link per account, initial 1:1 active client link pending owner policy. I open reviews by source and candidate. Validate meaningful endpoints for each review kind. Restrict evidence to reviewers, retain decisions. |
| F5 `client_notes`, `pets`, `client_pet_links` | Notes `client_id FK`, `body text`, `supersedes_id FK self?`. Pets `name text`, `search_name text`, `species text`, `breed text?`, `sex text?`, `birth_date date?`, `color text?`, `microchip text?`, `state text`. Guardian link `client_id FK`, `pet_id FK`, `role text`, `starts_at timestamptz`, `ends_at timestamptz?`. | I names and non-null chip, flag duplicates for review. U current primary guardian per pet and U active client/pet pair. End must follow start. Changes keep history. No cascading deletion from clients. |
| F5 `pet_images`, `pet_measurements` | Images `pet_id FK`, `asset_id FK`, `caption text?`, `taken_at timestamptz?`, `position int`. Measurements `pet_id FK`, `visit_id FK?`, `measured_at timestamptz`, `weight_kg numeric(8,3)?`, `temperature_c numeric(5,2)?`. | U live position and asset link per pet; order nonnegative. Private JPG/PNG and 5 MB limit enforced before attachment. At least one measurement, weight positive and validated units. I pet/time. Corrections attributed. |

```mermaid
erDiagram
  ACTORS ||--o| STAFF_ACCOUNTS : attributes
  ACTORS ||--o| CUSTOMER_ACCOUNTS : attributes
  STAFF_ACCOUNTS o|--o{ AUTH_SESSIONS : owns
  CUSTOMER_ACCOUNTS o|--o{ AUTH_SESSIONS : owns
  AUTH_SESSIONS ||--o{ AUTH_SESSION_ROTATIONS : rotates
  STAFF_ACCOUNTS ||--o{ STAFF_ROLES : assigned
  ROLES ||--o{ STAFF_ROLES : grants
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : scoped
  CUSTOMER_ACCOUNTS ||--o{ CUSTOMER_CLIENT_LINKS : verified
  CLIENTS ||--o{ CUSTOMER_CLIENT_LINKS : linked
  CLIENTS ||--o{ CLIENT_CONTACTS : uses
  CLIENTS ||--o{ CLIENT_ADDRESSES : uses
  CLIENTS ||--o{ CLIENT_PET_LINKS : guardian
  PETS ||--o{ CLIENT_PET_LINKS : linked
  PETS ||--o{ PET_IMAGES : owns
  PETS ||--o{ PET_MEASUREMENTS : tracks
```

## Campaign and clinic

| Phase and table | Purpose, keys and important columns | Constraints, indexes and lifecycle |
| --- | --- | --- |
| M `campaigns`, `campaign_days`, `campaign_slots` | Campaign `public_id text`, `slug text`, `title text`, `sponsor text`, `organizer text`, `venue text`, `map_query text`, `registration_start/end timestamptz`, `active bool`, `duration_locked bool`. Day `campaign_id FK`, `local_day date`, `opens_at time`, `slot_minutes int`, `capacity int`, `enabled bool`. Slot `campaign_day_id FK`, `slot_number int`, `starts_at timestamptz`, `eligible bool`. | U public ID and slug, U campaign/day and day/slot. Restrict registration times to ascending, positive capacity/slot and supported durations/day bounds. Disable slots under schedule lock. Retain historical slot numbers. |
| M `campaign_slot_blocks`, `campaign_appointments` | Block `slot_id FK`, `public_id text?`, `reason text?`, `ended_at timestamptz?`. Appointment `public_id text`, `campaign_id FK`, `slot_id FK?`, `guardian_snapshot jsonb`, `pet_snapshot jsonb`, `registration_snapshot jsonb`, `guardian_phone_key text?`, `pet_name_key text?`, `local_day date`, `slot_number int`, `starts_at timestamptz?`, `status text`, `active bool`, `booking_source text`, `notes text?`, `revision bigint`, future `client_id FK?`, `pet_id FK?`. | U active block per slot. U active booking on slot, U scoped active normalized guardian/pet where equivalent to source. Composite scope enforces slot belongs to appointment campaign, using FK via day or carried scoped keys. Null slot reserved for imported exceptions. I campaign/day, status and structured search. JSON snapshots have versioned shape and preserve what registrants submitted. Payment claim owns payment decision. |
| F4/6 `doctor_profiles`, `doctor_schedule_rules`, `doctor_schedule_exceptions` | Doctor `staff_id FK`, `registration_no text`, `display_name text`; recurring rules `doctor_id FK`, `weekday smallint`, `starts_local time`, `ends_local time`, `effective_from date`, `effective_to date?`; exceptions `doctor_id FK`, `period tstzrange`, `kind text`, `reason text?`. | U doctor/staff, I doctor/schedule, review registration number uniqueness policy. Check weekday and range bounds. Effective schedule validated under doctor/day lock. Soft-retire without deleting appointments. |
| F6 `clinic_appointments`, `visits`, `clinical_observations` | Appointment `pet_id FK`, `client_id FK`, `doctor_id FK`, `period tstzrange`, `reason text`, `status text`, `revision bigint`. Visit `appointment_id FK`, `seen_at timestamptz`, `state text`, `signed_at timestamptz?`. Observation `visit_id FK`, `kind text`, `body text`, `supersedes_id FK self?`, `signed_at timestamptz?`. | I calendar start/doctor and pet, U visit per appointment. Exclusion of overlaps for approved occupying statuses and same doctor, via GiST if supported. A doctor/day row lock with overlap check and guarded schedule writers is fallback. Support scheduled, arrived, in-progress, completed, cancelled and no-show. Signed clinical content amended by attributed entries. |
| F7 `vaccines`, `vaccination_records`, `checkups` | Vaccine `name text`, `interval_value int`, `interval_unit text`, `active bool`, `sku_id FK?`. Vaccination `pet_id FK`, `doctor_id FK`, `visit_id FK?`, `campaign_appointment_id FK?`, `vaccine_id FK`, `batch_id FK?`, `batch_label text`, `administered_on date`, `due_on date?`, `schedule_snapshot jsonb`. Checkup `pet_id FK`, `doctor_id FK`, `visit_id FK?`, `performed_on date`, `next_due_on date?`, `notes text?`. | U active normalized vaccine name, positive interval in days/months. I due dates, pet/date and visit. Date and provenance constraints, no invented completed vaccinations from booking status. An optional campaign vaccination is explicit new clinical evidence. Amend prior records with audit, no deletion from timeline. |
| F9 `prescriptions`, `prescription_versions`, `prescription_items` | Header `visit_id FK`, `doctor_id FK`. Version `prescription_id FK`, `version_no int`, `state text`, `instructions text?`, `issued_at timestamptz?`, `previous_version_id FK?`, `issuer_snapshot jsonb`. Item `version_id FK`, `sku_id FK`, `line_no int`, `medicine_label text`, `dose text`, `frequency text`, `duration_days int`, `directions text?`. | U version number/header, U line position/version, one editable draft/header. Positive number/duration. Final versions are immutable, corrections issue successor. Stock rules apply to later dispensing or invoice, not prescribing. |

Carry the current 70 BDT campaign intake charge into the typed settings as a separate authoritative key, preserving a single global value until a campaign-specific price policy is approved. Snapshot the amount and consent version on each submission. To coordinate scheduling, acquire the campaign row in shared mode for booking, blocking, reopening and claims that release capacity, then take exclusive locks on affected days/slots in ascending order. Configuration writers take the campaign row exclusively before modifying dates or eligible slots. Use one fixed order when also locking appointment and claim rows. All writers must participate so uniqueness plus locked absence checks prevent both an active block and a booking on the same slot.

```mermaid
erDiagram
  CAMPAIGNS ||--o{ CAMPAIGN_DAYS : configures
  CAMPAIGN_DAYS ||--o{ CAMPAIGN_SLOTS : offers
  CAMPAIGN_SLOTS o|--o{ CAMPAIGN_APPOINTMENTS : reserves
  CAMPAIGN_SLOTS ||--o{ CAMPAIGN_SLOT_BLOCKS : blocks
  CLIENTS o|--o{ CAMPAIGN_APPOINTMENTS : reconciled
  PETS ||--o{ CLINIC_APPOINTMENTS : attends
  DOCTOR_PROFILES ||--o{ CLINIC_APPOINTMENTS : sees
  CLINIC_APPOINTMENTS ||--o| VISITS : becomes
  VISITS ||--o{ CLINICAL_OBSERVATIONS : records
  PETS ||--o{ VACCINATION_RECORDS : receives
  PETS ||--o{ CHECKUPS : receives
  VISITS ||--o{ PRESCRIPTIONS : orders
  PRESCRIPTIONS ||--o{ PRESCRIPTION_VERSIONS : versions
  PRESCRIPTION_VERSIONS ||--o{ PRESCRIPTION_ITEMS : contains
```

## Catalogue, inventory and commercial orders

| Phase and table | Purpose, keys and important columns | Constraints, indexes and lifecycle |
| --- | --- | --- |
| M `categories`, `products`, `skus`, `sku_label_history` | Category `public_id text`, `name text`, `slug text`, `active bool`. Product `public_id text`, `category_id FK?`, `slug text`, `name text`, `description text`, `enabled bool`, `has_variants bool`, `catalogue_revision bigint`, future `kind text`. SKU `product_id FK`, `legacy_variant_id text?`, `is_base bool`, `label text?`, `code text?`, `barcode text?`, `regular_price numeric`, `discounted_price numeric?`, `enabled bool`, `retired_at timestamptz?`, future `reorder_level bigint?`, `lot_tracked bool`. Label history `sku_id FK`, `label text`, `recorded_at timestamptz?`. | U public IDs, live slugs, U base/product, U product/legacy ID, U normalized assigned codes/barcodes subject to review. Product type values cover medicine, food, accessory and diagnostic kit. Checks nonnegative prices, discount ≤ regular, base and variant identity consistency. I category, enabled/search and historical normalized labels. Ambiguous label history can exist and may require manual resolution. |
| F8 `medicine_details`, `suppliers`, `purchases`, `purchase_items` | Medicine `sku_id FK`, `generic_name text?`, `strength text?`, `form text?`, `base_unit text`. Supplier `name text`, `contact jsonb?`, `code text?`. Purchase `supplier_id FK`, `external_number text?`, `status text`, `received_at timestamptz?`. Lines `purchase_id FK`, `line_no int`, `sku_id FK`, `quantity bigint`, `unit_cost numeric(20,6)`, `batch_label text?`, `expires_on date?`. | U SKU medicine detail, assigned supplier code, supplier/external number when reliable and purchase/line. Check positive quantity, nonnegative cost. Receipts are posted once and corrected by attributed counterevents. A split lot receipt uses separate lines or event allocations. |
| M/F8 `inventory_locations`, `stock_batches`, `stock_balances`, `inventory_events`, `inventory_movements`, `stock_reservations` | Location `code text`, `active bool`. Batch `location_id FK`, `sku_id FK`, `purchase_item_id FK?`, `lot_label text?`, `received_at timestamptz?`, `expires_on date?`, `unit_cost numeric(20,6)?`, `state text`, `origin text`. Balance `batch_id FK`, `on_hand bigint`, `reserved bigint`, `revision bigint`. Event `dedupe_key text`, `kind text`, `order_item_id FK?`, `invoice_item_id FK?`, `purchase_item_id FK?`, `adjustment_id FK?`, `reverses_event_id FK?`, `effective_at timestamptz`. Movement `event_id FK`, `batch_id FK`, `on_hand_delta bigint`, `reserved_delta bigint`, `cost_snapshot numeric(20,6)?`. Reservation `batch_id FK`, `order_item_id FK?`, `invoice_item_id FK?`, `quantity bigint`, `state text`, `revision bigint`. | U location code, U compatibility opening batch/SKU/location, I eligible batch SKU/location/expiry, U balance/batch, U command and event/batch; CHECK 0 ≤ reserved ≤ on_hand. Nonzero deltas, quantity positive, valid source fields per command. U live reservation source-line/batch, source XOR. Posted journal immutable. Archive exhausted/expired batches, never reuse lot provenance. |
| F8 `stock_adjustments` | `batch_id FK`, `quantity_delta bigint`, `reason text`, `state text`, `approved_by FK actors?`, `approved_at timestamptz?`. | Nonzero quantity and approval rules. I state/batch. Correction creates new signed event. |
| M `legacy_stock_recovery` | Immutable imported stock evidence with mutable disposition. `source_movement_key text`, `source_order_key text`, `source_product_key text?`, `order_item_id FK?`, `sku_id FK?`, `kind text`, `observed_state text`, `disposition text`, `reported_quantity bigint?`, `source_revision bigint?`, `evidence_ref text`, `resolution_event_id FK?`. | U source movement key, I disposition/time and source order. Require documented matching source credit/deduction before resolving. Preserve applied evidence through the retry window. An actionable retry posts to the real ledger once. |
| M `carts`, `cart_lines` | Cart `public_id text`, `customer_id FK`, `revision bigint`. Line `cart_id FK`, `line_key text`, `product_id FK?`, `sku_id FK?`, `quantity bigint`, `legacy_target jsonb?`. | U cart/customer, U line key/cart, U live resolved SKU/cart. Positive quantity, SKU/product consistency. Drop purchased quantities only in atomic checkout commit and only captured line identity. Unresolved legacy lines are unavailable and removable. |
| M `checkout_attempts`, `orders`, `order_items`, `order_status_events` | Attempt `customer_id FK`, `request_key text?`, `fingerprint text?`, `fingerprint_version text?`, `quote jsonb?`, `state text`, `order_id FK?`, `source_order_public_id text?`, `legacy_snapshot jsonb?`. Order `customer_id FK?`, `public_id text`, `order_number text`, `shipping_snapshot jsonb`, `subtotal numeric`, `shipping_fee numeric`, `total numeric`, `status text`, `active bool`, `revision bigint`, `restoration_state text?`, `legacy_owner_id text?`. Item `order_id FK`, `line_no int`, `product_id FK?`, `sku_id FK?`, `quantity bigint`, `regular_price numeric`, `discounted_price numeric?`, `line_total numeric`, `sku_snapshot jsonb`, `cart_line_key text?`. Status `order_id FK`, `sequence bigint`, `status text`, `occurred_at timestamptz`, `actor_id FK?`, `legacy_actor text?`, `command_key text?`. | U customer/idempotency key, legacy ID and linked published order, partial U unresolved checkout/customer when relevant. U order public/number; U order/line and order/history sequence, U known command/order. I customer/status/time and recovery state. New published orders require owner and valid item rows. Historical missing references remain immutable evidence. Preserve order snapshots on disable/cancel, and publication is separate from fulfillment. |

```mermaid
erDiagram
  CATEGORIES o|--o{ PRODUCTS : classifies
  PRODUCTS ||--o{ SKUS : identifies
  SKUS ||--o{ STOCK_BATCHES : held
  INVENTORY_LOCATIONS ||--o{ STOCK_BATCHES : locates
  PURCHASE_ITEMS o|--o{ STOCK_BATCHES : receives
  STOCK_BATCHES ||--|| STOCK_BALANCES : projects
  STOCK_BATCHES ||--o{ INVENTORY_MOVEMENTS : changes
  INVENTORY_EVENTS ||--o{ INVENTORY_MOVEMENTS : posts
  STOCK_BATCHES ||--o{ STOCK_RESERVATIONS : holds
  CUSTOMER_ACCOUNTS ||--o| CARTS : owns
  CARTS ||--o{ CART_LINES : contains
  CUSTOMER_ACCOUNTS ||--o{ CHECKOUT_ATTEMPTS : originates
  CHECKOUT_ATTEMPTS o|--o| ORDERS : publishes
  ORDERS ||--o{ ORDER_ITEMS : contains
  ORDERS ||--o{ ORDER_STATUS_EVENTS : records
  ORDER_ITEMS o|--o{ STOCK_RESERVATIONS : allocates
```

## Billing, settings and provenance

| Phase and table | Purpose, keys and important columns | Constraints, indexes and lifecycle |
| --- | --- | --- |
| M/F9 `receivables`, `payment_claims` | Receivable `order_id FK?`, `campaign_appointment_id FK?`, `client_id FK?`, `currency char(3)`, `kind text`. Claim `receivable_id FK`, `reference text?`, `reference_key text?`, `method text`, `amount numeric`, `user_attested bool?`, `state text`, `decided_by FK actors?`, `decided_at timestamptz?`, `rejection_reason text?`, `legacy_state jsonb?`. | Exact source exclusivity by kind. Shop/campaign unique source association. One active claim per current source, scoped active reference uniqueness per shop or campaign via checked denormalized scope key. Support direct clinic receivable owned by client. New decisions require actor and timestamp, preserve legacy gaps with exceptions. |
| F9 `service_catalogue`, `invoices`, `invoice_items`, `invoice_sequences` | Service `code text`, `name text`, `unit_price numeric`, `active bool`. Invoice `receivable_id FK`, `client_id FK?`, `pet_id FK?`, `visit_id FK?`, `number text?`, `status text`, `issued_at timestamptz?`, `gross numeric`, `discount numeric`, `net numeric`, `billing_snapshot jsonb`. Item `invoice_id FK`, `line_no int`, `kind text`, `sku_id FK?`, `service_id FK?`, `label text`, `quantity bigint`, `unit_price numeric`, `line_discount numeric`, `line_total numeric`. Sequence `series text`, `year int`, `last_issued bigint`. | U service code, receivable/invoice, issued full number, invoice/line, sequence/series/year. Check allowed line references and nonnegative amounts, discount ≤ gross, valid issuance state. Finalized version and number immutable. No recycled issued numbers. |
| F9 `payment_receipts`, `payment_allocations`, `refunds`, `refund_allocations`, `invoice_adjustments` | Receipt `claim_id FK?`, `provider_account_key text?`, `external_reference_key text?`, `method text`, `amount numeric`, `currency char(3)`, `posted_at timestamptz`, `command_key text`. Allocation `receipt_id FK`, `receivable_id FK`, `amount numeric`. Refund `receipt_id FK`, `amount numeric`, `external_ref text?`, `command_key text`, `state text`, `completed_at timestamptz?`. Refund allocation `refund_id FK`, `allocation_id FK`, `amount numeric`. Adjustment `invoice_id FK`, `amount_delta numeric`, `kind text`, `reason text`, `command_key text`. | U claim receipt and reviewed provider/reference pair where known, command per event, allocation/receivable pair and refund/allocation pair. Positive magnitudes except signed nonzero corrections. Financial transaction locks paid amount, net due, allocation and refund caps. Append or counterpost entries. Refund policy and workflow require owner approval. |
| M `business_settings` | `setting_key text`, `version bigint`, `amount numeric?`, `currency char(3)?`, `value jsonb?`. Typed settings validated by key, including singleton delivery charge. | U setting key, nonnegative BDT fee and positive version, check one value type per key. Typed updates and revision check in checkout, with audit history. Retain previous amount in order snapshot. |
| M/F4 `audit_events` | `actor_id FK`, `action text`, `resource_type text`, `resource_key text`, `before_redacted jsonb?`, `after_redacted jsonb?`, `occurred_at timestamptz`, `request_key text?`. Actor with current effective role context where needed. | I resource/time, actor/time. Append-only grants and independent protected retention copy. Do not snapshot secrets or full sensitive payloads unnecessarily. System recovery events are attributable. |
| M `import_runs`, `legacy_id_map`, `migration_exceptions`, `legacy_document_snapshots`, `cutover_change_log` | Run `source_digest text`, `mapping_version text`, `status text`. Map `source_collection text`, `source_id text`, `target_kind text`, `target_id uuid`, `digest text`, `run_id FK`. Exception `run_id FK`, `source_key text`, `issue_code text`, `severity text`, `evidence_ref text?`, `disposition text`. Snapshot `source_key text`, `digest text`, `evidence_ref text`, `document_version text`. Change `sequence bigint`, `command_key text`, `compatibility_version text`, `payload_ref text`, `state text`. | U source snapshot/mapping version, source namespace/id/target kind, exception/run/key/code and change sequence/command. Composite embedded IDs include parent and stable key. Polymorphic targets verified by importer. References point to protected artifacts, no raw PII in ops output. Preserve through approved recovery/retention windows. |

```mermaid
erDiagram
  ORDERS o|--o| RECEIVABLES : balance_scope
  CAMPAIGN_APPOINTMENTS o|--o| RECEIVABLES : balance_scope
  CLIENTS o|--o{ RECEIVABLES : owes
  RECEIVABLES ||--o{ PAYMENT_CLAIMS : claims
  RECEIVABLES ||--o| INVOICES : billed
  INVOICES ||--o{ INVOICE_ITEMS : comprises
  SKUS o|--o{ INVOICE_ITEMS : sold
  INVOICE_ITEMS o|--o{ STOCK_RESERVATIONS : allocates
  PAYMENT_CLAIMS o|--o| PAYMENT_RECEIPTS : substantiates
  PAYMENT_RECEIPTS ||--o{ PAYMENT_ALLOCATIONS : allocates
  RECEIVABLES ||--o{ PAYMENT_ALLOCATIONS : receives
  PAYMENT_RECEIPTS ||--o{ REFUNDS : returns
  REFUNDS ||--o{ REFUND_ALLOCATIONS : distributes
  INVOICES ||--o{ INVOICE_ADJUSTMENTS : corrects
```

## Assets, communication and recovery

| Phase and table | Purpose, keys and important columns | Constraints, indexes and lifecycle |
| --- | --- | --- |
| M/F5/9 `assets`, `product_images`, `documents` | Asset `provider text`, `provider_scope text?`, `object_key text?`, `legacy_url text?`, `access_class text`, `mime_type text?`, `bytes bigint?`, `sha256 text?`, `state text`, `ownership_verified bool`. Product link `product_id FK`, `asset_id FK`, `position int`. Document `asset_id FK`, `prescription_version_id FK?`, `invoice_id FK?`, `visit_id FK?`, `template_version text`, `document_kind text`, `issued_at timestamptz`. | U owned provider/scope/key, product position and live asset per product. Check nonnegative sizes and position. Document one qualified owner per kind, U owner/template/version as applicable. Private medical references survive product changes. Cleanup only if owned, unreferenced and marked transactionally. Historic generated shop/campaign PDFs retain source rendering eligibility. |
| F10 `communication_consents`, `notification_templates` | Consent `client_id FK`, `contact_id FK?`, `channel text`, `purpose text`, `decision text`, `effective_at timestamptz`, `source text`, `evidence_ref text?`. Template `template_key text`, `channel text`, `locale text`, `version int`, `content text`, `provider_template_key text?`, `approval_state text`. | I latest consent by target/channel/purpose; stable event IDs and guarded latest decision. U version per channel/locale/template. Active template approval required where provider policy demands. STOP records immediate suppression and invalidates pending sends. |
| F10 `messages`, `message_delivery_attempts`, `scheduled_reminders` | Message `client_id FK`, `contact_id FK?`, `template_id FK?`, `document_id FK?`, `direction text`, `channel text`, `body_private text?`, `provider_message_id text?`, `state text`, `sent_at timestamptz?`, `dedupe_key text`. Attempt `message_id FK`, `attempt_no int`, `provider_event_key text?`, `occurred_at timestamptz`, `outcome text`, `error_code text?`. Reminder `client_id FK`, `vaccination_id FK?`, `checkup_id FK?`, `appointment_id FK?`, `event_key text`, `due_on date`, `offset_days int`, `scheduled_at timestamptz`, `state text`. | U logical message and scoped provider IDs, attempt sequence/message and provider callback key. I state/time. U source/due revision/kind/offset via key, source XOR. Record every result and authenticated callback, archive protected content under policy. |
| M/F10 `outbox_jobs`, F12 `data_requests` | Outbox `job_type text`, `dedupe_key text`, `payload_ref text`, `run_at timestamptz`, `state text`, `attempts int`, `lease_until timestamptz?`, `claim_token uuid?`, `last_issue text?`. Data request `client_id FK?`, `customer_id FK?`, `kind text`, `state text`, `verified_at timestamptz?`, `resolved_at timestamptz?`, `export_asset_id FK?`, `disposition_ref text?`. | U job type/key, I due pending and abandoned lease. Check positive budget and valid state, payload is reference to secured data. Purge payload and retain dedupe only under policy. Data request scope required, I state/time. All request actions audited. |
| O `report_snapshots` | `metric_key text`, `period_start/end date`, `definition_version int`, `filters_key text`, `metrics jsonb`, `measured_through timestamptz`. | U definition/period/filters. Rebuildable cache, never financial authority. |

```mermaid
erDiagram
  ACTORS ||--o{ AUDIT_EVENTS : attributes
  ASSETS ||--o{ PRODUCT_IMAGES : publishes
  ASSETS ||--o{ PET_IMAGES : protects
  ASSETS ||--o{ DOCUMENTS : stores
  PRESCRIPTION_VERSIONS o|--o{ DOCUMENTS : renders
  INVOICES o|--o{ DOCUMENTS : renders
  CLIENTS ||--o{ COMMUNICATION_CONSENTS : authorizes
  CLIENTS ||--o{ SCHEDULED_REMINDERS : due
  CLIENTS ||--o{ MESSAGES : exchanges
  NOTIFICATION_TEMPLATES o|--o{ MESSAGES : renders
  DOCUMENTS o|--o{ MESSAGES : attaches
  MESSAGES ||--o{ MESSAGE_DELIVERY_ATTEMPTS : records
  CLIENTS o|--o{ DATA_REQUESTS : requests
```

## Previous-phase guarantees and regression plan

| Guarantee | PostgreSQL and application enforcement | Required parity regression |
| --- | --- | --- |
| Staff/customer separation | Realm-specific credentials, token claims and session FK XOR. Server policies select the intended realm. | Equal emails in both realms, wrong token purpose, crossed cookies and inactive principals fail correctly. |
| Account generation and revocation | Principal row locked first. Disable/bump generation and revoke sessions in one transaction. | Disable and re-enable with multiple devices and paused refresh. Old credentials fail, fresh login succeeds. |
| Refresh rotation | Lock principal then session. Compare current generation/version and token hash. Bound grace and prior versions. | Two concurrent refreshes, replay, logout and old-version denial. |
| Campaign scope and addressing | Campaign predicate carried into every detail, mutation, export and document query. Scoped slot FKs. | Same-looking campaigns, wrong-campaign booking IDs, export and PDF denial. |
| Private customer cache | Owner-conditioned lookups and existing session-keyed TanStack Query lifecycle. | Logout, network failure and account switching cannot recover another user's data. |
| Payment transitions and documents | Claim and associated receivable/order/booking under transaction. Existing policy governs document availability. | Verification vs rejection/cancellation, forbidden fulfillment, paid cancellation and unauthorized or ineligible documents. |
| Order lifecycle | Conditional expected state, event unique command key, stock and state transitions committed together. | One approval/history and valid fulfillment, checkout drafts excluded, archived items stay readable. |
| Checkout idempotency | U customer/key with canonical fingerprint and locked stable result. Legacy fingerprint rules versioned. | Matching retry same order; conflicting retry rejected; lost response and legitimate repeat. |
| Movement dedupe and conditional stock | U event key, balance locks/checks and stable SKU FKs and revision. | Multi-SKU failure, last unit race, one restore after concurrent cancellation and stale edit. |
| Stable product/variant ID | Independent SKU key immutable. No rename-driven stock selection for live records. | Rename, disable, retire, repeated edit, historical missing/ambiguous SKU. |
| Cart versioning | Owner cart lock, revision and stable captured line identities. Checkout subtracts only purchased quantities. | Failed checkout keeps cart, concurrent additions stay, replay cannot remove more. |
| Campaign scheduling | Lock campaign for configuration and ordered day/slot rows for operations. Same transaction handles active booking or block. | Booking vs block/capacity change, cancellation/reopen, paid rejection, invalid date/slot. |
| Product images | Managed asset row/ref checks, unique provider key and leased external cleanup. | Concurrent upload/save/remove, shared assets, no delete after failed product save. |
| Interrupted operations | Atomic domain commits, durable outbox and inspectable imported recovery records. | State durable after process interruption, no duplicated stock, history, PDF issuance or dispatch. |

Campaign relational writers can retire the Mongo schedule guard after the same ownership boundary is proven. SQL transactions replace single product receipt coordination for new stock operations. External image deletion keeps a durable state machine because a database transaction cannot roll back a provider request. Imported guards, receipts and interrupted operations remain evidence until disposition is recorded.
