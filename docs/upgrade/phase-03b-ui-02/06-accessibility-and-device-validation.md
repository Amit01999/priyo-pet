# Accessibility review · Phase 3B.UI.2

**Local checks passed within the observed scope. Manual validation pending.** WCAG 2.2 AA is the target for production. The checks use synthetic content. A markup name check or visual inspection alone cannot establish conformance.

| Area | Evidence and known limitations |
| --- | --- |
| Contrast and status | Sampled white-background ratios from the current tokens: main text 14.15:1, secondary text 6.40:1, teal/white 5.29:1, input edge 3.43:1 and ring on white 4.62:1. Critical warnings, payment and stock states include text plus a visual cue. Badge combinations, graphs and forced colors need a comprehensive manual pass. |
| Keyboard navigation | Browser exercised route title focus, Ctrl+K, search Enter, clinical autocomplete ArrowDown/Enter, dialog Tab containment, Escape and trigger restoration. Confirmations now connect their consequences to the dialog description. |
| Fields and announcements | Labels and visible required markers, first invalid field, summary and named photo chooser were exercised. Scoped table headers and alert/status markup are present. Human review of reading order and announcement timing remains. |
| Sticky content and reflow | 224 combinations and interaction checks include mobile prescription and POS, short-height drawers, keyboard focus visibility and reduced motion. A temporary local Chromium profile verified actual 200% tab zoom, 1,348 to 674 CSS px. The patient context drawer opened and the focused payment input was unobscured. The 320×480 and compact simulated 2× layouts were separate checks. Native mobile keyboards still need device verification. |
| Language | English and Bengali long labels, touch controls, statuses, financial numerals, dates and drafts were reviewed. Native date widgets may follow the browser/OS. Final Bengali wording belongs to the owner review. |
| Touch and AT | Common primary touch targets aim for 44 px. Compact controls, full screen readers and physical hardware remain pending. Chromium emulation supports preliminary layout review only. |

## Manual NVDA, VoiceOver and TalkBack guide

1. Use NVDA with Windows Chromium or Firefox. Repeat with VoiceOver on Safari and TalkBack on Android where available. Record speech output, action, role, URL, locale, device and browser. Use the isolated preview and fictional records.
2. Traverse landmarks and headings. Select a workspace, confirm the current page, expand the menu and locate the first action. Verify headings and all form controls in English and Bengali.
3. Open global search, populate results, navigate with keyboard or swipe, open a record and close via Escape or the close action. Check containment and restoration. Repeat for a confirmation and a nested invoice or version preview.
4. Submit a blank intake form. Verify the error summary is announced once, focus reaches the first invalid field, and the field error and required status are read. Test invalid photo type, missing optional fields and a missing portrait.
5. Open the mobile prescription and identify pet, weight/date, allergy and handling as words before entering medication. Check the sticky strip, autocomplete active option and history drawer. Verify focused fields stay visible while typing.
6. Read a Bengali table and a reformatted mobile card. Confirm column labels and row actions when reading by table and keyboard. Open an invoice, read subtotal, discount, paid and outstanding, then return to the same place.
7. Use browser zoom 200%, narrow reflow and OS text enlargement separately. Test portrait/landscape, native date/photo picker and software keyboard on a device. Scroll every overlay with focus through the last button. Check forced colors, reduced motion and plain-language status with colors removed.
8. Record pass/fail, severity, actual output, screenshot if useful and requested change. A second manual pass after fixes establishes the evidence for approval.

| Check | Build | Device/AT/browser | Locale | Observed result | Evidence or correction | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | Pending |

[Physical-device checklist](../phase-03b-ui-02-artifacts/physical-device-checklist.md) · [Workflow guide](../phase-03b-ui-02-artifacts/staff-usability-test-guide.md)

[Browser workflow results](04-workflow-usability-verification.md)
