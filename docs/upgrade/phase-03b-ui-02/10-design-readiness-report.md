# Phase 3B.UI.2 · Design readiness

| Evidence or release state | Status |
| --- | --- |
| Prototype implementation | Verified at current scope. Coverage matrix identifies partial and planned features |
| Local technical verification | PASS for regression suites, browser scenarios, 224 layouts, TypeScript, builds, preview isolation and review package |
| Owner design approval | Pending D12, including the separate dashboard reference and 18 area decisions |
| Staff usability acceptance | Unverified on real staff. Named timed tasks, clinical terminology and device observations pending |
| Production implementation | Existing platform retained. New clinical production work pending staged scope |
| Production deployment | Separate approval and authorized evidence required |

## Reviewed and corrected

Reviewed the 11-page V1 owner PDF and seven-page V2 PDF, the master register, tracker, revised architecture/decisions/roadmap, 3A.2 readiness, PostgreSQL foundation and concurrency evidence, prior design/refinement and review package, actual preview source and repeatable browser paths. No standalone dashboard reference was identified. The design direction and architecture baseline remain the basis of the proposal.

- Added a named appointment detail action to family visit summaries. Had previously required locating the same visit on a second screen. Doctor actions preserve the assigned-doctor scope.
- Added a message on stale clinical deep links so staff can determine why the editor is unavailable. Existing protection against substituting another patient is retained.
- Connected confirmation descriptions to the accessible dialog title and improved column header scope. Cleared the prior workspace's toast on a role switch after a phone capture exposed stale feedback.
- Added localized review states for offline, permission denied, read-only, stale data, long names and large amounts. Existing empty/error/validation and loading examples were retained. Loading sample is guarded against repeated activation and cancels its timer on navigation.
- Changed `design-preview/{ClientScreens.tsx,main.tsx,showcase.tsx,translations.ts,ui.tsx}`. Added `server/tests/browser/designValidation.cjs`. Existing unit and browser assertions were retained. Added the two Phase 3B.UI.2 documentation directories and one tracker evidence entry.

## Results and boundaries

| Check | Result | Evidence boundary |
| --- | --- | --- |
| Backend | 129 passed, 20 files | Isolated MongoDB with generated data and test doubles. Test binary 7.0.24 selected from local cache. Expected simulated provider/write errors and version notice |
| Frontend | 40 passed, six files | Existing Vitest suite, including the prior prototype, security and payment/inventory regression tests |
| PostgreSQL foundation | 37 passed, six files | Isolated loopback test cluster on 55433, stopped after checks. Includes 69 legacy route/HTTP contracts and synthetic search verification |
| Automated suite total | **206 passed, zero failures** | Same suite baseline plus eight separate Chromium workflow cases. No unit assertion removed |
| Chromium | PASS | Earlier interaction suite and new A–H suite; local GETs only. Initial parallel launches exceeded startup timeout. Serial workflow checks and revised locators passed |
| Responsive | 224/224, plus populated states | 14 screens × two languages × eight sizes, Android Chrome emulation, 320×480 reflow and short-height checks |
| Accessibility | Partial | Dialog keyboard and focus, error semantics, sample contrast, accessible names and actual 200% Chromium zoom passed. Screen readers, complete contrast audit, physical touch and native keyboard/pickers pending |
| TypeScript and relevant lint | PASS | Application and standalone preview including unused-symbol checks, backend build, foundation type check, preview ESLint and Chromium runner syntax |
| Builds and existing operation | PASS | Both production builds. Public home rendered and preview path showed the ordinary 404 using built frontend assets. The MongoDB-backed suite ran independently of PostgreSQL configuration. Existing Browserslist and large bundle warnings remain |
| External and production isolation | PASS locally | Browser guards monitored external and API attempts. No preview-specific markers in production assets. No live data, provider calls or deployment evidence |
| Package | PASS | 50 current full-page screenshots, 38 retained interaction examples, 12 new detail captures, two contact sheets and 22-page bilingual PDF. Embedded Bengali regular and bold fonts, rendered pages, Markdown links and ZIP read-back checked |

See [workflow evidence](04-workflow-usability-verification.md), [device and accessibility checks](06-accessibility-and-device-validation.md), [UI coverage](01-ui-requirements-coverage.md) and [owner review](../phase-03b-ui-02-artifacts/owner-demonstration-guide.md).

## Decision on isolated Phase 3B.2

**Technically ready to start as its own authorized phase**, within the approved architecture and isolated test constraints. 3B.1 transaction, compatibility and localization proofs are present, and the UI design reference is independent of realm-aware account adapters, session generation/rotation, credential compatibility and fixture enrollment/challenge/recovery prototypes. Preserve BASE-01–03, test old-session/role changes and both administrator and superadministrator paths, and use the MongoDB application as compatibility baseline. Keep real MFA policy, recovery, staff privilege and audit views gated under D02/D10/D22a. Phase 4 owns enforcement before relevant release. D22b document QR policy belongs to later clinical/billing work.

Before approved production staff UI development, collect the separate dashboard reference, per-area checklist, role/field decisions and bilingual terms. Use the independent staff trial to validate timing and real devices. Stage with synthetic data first. Obtain separate approval for hosted data migration/cutover and production deployment. Phase 3B.2 implementation has not started. [Approved roadmap boundaries](../phase-03a-v2/08-implementation-roadmap.md)
