# PriyoPet Phase 3A architecture

## Executive summary

Use PostgreSQL as the long-term system of record, with Drizzle ORM and node-postgres behind domain repositories in the existing TypeScript and Express application. Keep MongoDB authoritative while an isolated PostgreSQL copy proves parity. Move the coupled commerce, stock and payment writers together through a controlled write freeze. Retain a tested recovery path and retire operational MongoDB access after the rollback window closes. React, Tailwind, TanStack Query, public and administrative routes, and existing authorization and workflow tests carry forward.

The proposed design separates staff and customer credentials, links customer accounts to verified CRM records optionally, and preserves independent campaign applicant snapshots. Shop and pharmacy share SKU and stock authorities. Existing checkout commitments, campaign deposits and shop payments retain their original evidence. Future clinical invoices, recognized receipts and refunds are separate facts. A transactional outbox keeps message dispatch independent of clinical and financial commits.

Phases 1–2C established the baseline of 120 backend and 16 frontend tests, passing TypeScript checks and builds, and local Chromium verification. This phase reviewed source and requirements and produced design documents. It did not execute an application verification or migration, query any database, access secrets, or change schemas, code or tests.

## Key choices and risks

| Decision | Rationale and rollout risk |
| --- | --- |
| One PostgreSQL write authority at cutover | Cross-resource invariants are enforceable in one transaction. Production Mongo topology and recoverable downtime still require authorized verification. |
| Preserve compatible public identifiers and password hashes | Existing URLs and logins survive the switch. Plan a coordinated sign-in again with a new auth epoch. |
| Carry checkout and stock provenance forward | Apparent stock is insufficient to reconstruct prior lots, commits or credits. Reconcile unresolved legacy evidence before enabling affected writers. |
| Keep clinical access and assets private | Customer linking never grants clinical access automatically. Signed file access, consent history and protected audit records are explicit. |
| Separate existing workflows from new modules | Migrate existing functionality first, then deliver P1 features before P2 reporting. Financial recognition, staff scopes, reminder conflicts and production operational targets need approval. |

The owner's 11-page Bengali developer guide, including its architecture and delivery diagrams, supplies new requirements. Repository source supplies current behavior. PDF sections and acceptance criteria are mapped in the traceability document. Hosted operations and real historical data remain unverified.

## Documents

1. [Current architecture and MongoDB inventory](01-current-architecture.md)
2. [Database and access library decision](02-database-decision.md)
3. [Target database design and guarantees](03-target-database-design.md)
4. [Identity, CRM and clinical workflows](04-identity-and-crm-design.md)
5. [Inventory and finance](05-inventory-and-finance-design.md)
6. [Migration strategy and source mappings](06-migration-strategy.md)
7. [Validation, rollback and operations](07-validation-and-rollback.md)
8. [Owner PDF requirements traceability](08-pdf-requirements-matrix.md)
9. [Implementation roadmap](09-implementation-roadmap.md)
10. [Owner decisions and dependencies](10-owner-decisions.md)

Phase 3B can begin in isolation with database provisioning, contract fixtures and transaction prototypes. Source promotion remains gated by [reconciliation and rollback verification](07-validation-and-rollback.md) and the applicable [owner decisions](10-owner-decisions.md).
