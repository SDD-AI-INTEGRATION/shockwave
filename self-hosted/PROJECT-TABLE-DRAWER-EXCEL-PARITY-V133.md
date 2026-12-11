# Phase 3 — Project Table, Drawer & Excel parity v133

Baseline: main `2292847bca8e0cdcb4c222454a6502ce574f0257`, after merged PR #64.
Reference: retained published Sites v133 `projects.tsx`, `project-portfolio.tsx`, and `review-api.ts` export implementation. The source provenance in `SITES-V133-HANDOFF-PARITY.md` records published commit `def87cdf2d2556a78178f790c91b386a264ec280`.

## Result ordering and table

- Derive a cloned display view from the API-authorized snapshot rows and the authorized operational project list. Only the selected active publication receives current nonfinancial metadata and weekly notes, joined strictly by existing project UUID.
- Apply the existing manual filters and chart selection, then one stable sort before table pagination, drawer navigation, and Excel export. Missing values remain last in either sort direction. Monetary sorting preserves integer and decimal precision without coercing PostgreSQL amounts through JavaScript Number.
- Add sequential row numbering, sortable project metadata, dates, financial values, monthly invoices and weekly notes. Keep original workbook project codes, sticky project name, Conclusion colors, column preferences, and the explicit operational-management view.
- Show validated ISO/Excel dates as calendar dates. Values between minus Rp 5,000 and zero retain the v133 approximate-zero disclosure and exact original Rupiah. Summary totals use an accessible inline equivalent to avoid nested disclosure controls.
- Operational weekly-note columns use the same available sorting behavior, and operational row activation supports keyboard interaction. Self-hosted income labels identify operational data without a hardcoded reporting year.

## Drawer

- Opening an accessible linked workbook project attaches the selected report's raw, authorized snapshot context to the existing operational drawer. The lookup is by UUID and requires current financial access and an accessible operational project.
- Show the original workbook code, selected year/cutoff/revision, workbook metadata, contract portion, actual, positive remaining BA, forecast after cutoff, all twelve monthly invoices, billing/document state and Conclusion.
- Current operational details and editable weekly notes remain distinct from read-only imported workbook facts. Existing write permissions, baseline conflict detection and unsaved-edit guards remain in place.
- Snapshot-origin previous/next navigation follows the ordered filtered workbook result; operational-origin navigation follows its own management list. The standalone workbook drawer also navigates ordered permitted rows, shows position, disables boundary actions and restores focus.
- Unlinked or unavailable admin workbook rows keep their existing financial-only read-only presentation. Nonfinancial users receive no snapshot context.

## Excel

- The primary portfolio export always creates the canonical `Data proyek` sheet with 34 columns, both weekly notes and `Catatan SPK / PKS`. Legacy `Keterangan` maps to the current-week column.
- Export includes all filtered rows in the current table order, independent of the current page or hidden presentation columns. Row numbers follow that order; `No project` remains text.
- Financial source cells remain numeric million-Rupiah values at their original precision. The `#,##0.00` format changes display only. Zero, missing and negative values remain distinct, and valid dates become UTC Excel date cells with `yyyy-mm-dd` formatting.
- Current metadata/notes appear only for active rows linked to accessible operational UUIDs. Explicitly empty operational notes/dates remain empty rather than reviving older workbook values. Historical generated exports use the same canonical columns with the selected snapshot's values.
- The reconciliation sheet retains exact Rupiah strings. It does not add operational payments to workbook actuals or substitute whole-contract values for annual workbook portions.
- Generated exports are separate from archived original uploads. Snapshot records, source arrays, file hashes and original bytes remain unchanged. The existing operational-management report remains a separate export; it is not presented as the canonical portfolio import template.

## Validation

The existing shared-foundation CI entry imports the focused Phase 3 unit suite. It exercises ordering, date boundaries, exact amounts, active/historical/unauthorized overlays, explicit empty values, source immutability, and real ExcelJS serialization/reload of more than one display page. Formula-like text remains literal string cells.

The PostgreSQL browser suite retains existing access, publication, archive, original-file, weekly-edit, conflict and export checks. The new Phase 3 scenario publishes two linked projects and checks the shared table/drawer/export order, financial details, small-negative disclosure, live weekly-note export, historical isolation and unchanged source records/original upload bytes.

Required release evidence remains the complete PR CI, CodeQL and capacity/security gates on the proposed commit. Actual production rollout and business-data UAT are separate from this implementation.
