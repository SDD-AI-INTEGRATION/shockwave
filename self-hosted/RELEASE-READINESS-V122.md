# Phase 8 — release readiness (v122)

Baseline: 41623f4. Integration only. No production rollout or main merge is authorized by this change.

## Automated acceptance gates

- PR CI: existing dependency audit, backend typecheck/build, PostgreSQL integration tests (zero skipped), browser regression, legacy Sites and deployed UI builds. Browser screenshot artifacts contain synthetic data only; compare with Sites v122 manually.
- CodeQL Advanced: existing workflow; review unresolved alerts separately. A green workflow alone does not certify that no security findings exist.
- Capacity drill: disposable Docker stack, real 65-row imports, BAST save/export, OCR, concurrent workload, 100 authenticated GET requests at concurrency 10 (zero failures, p95 <= 2000 ms), CSP checks. ClamAV is disabled only for this synthetic capacity environment; real scanner acceptance remains a staging gate.
- Debian HTTPS config: secure cookie, no local/LAN HTTP auth bypass, enforced CSP, loopback web bind, no directly published database/backend/OCR/scanner ports. This validates Compose configuration, not the live TLS certificate or firewall.
- Debian GPG restore: same pg_dump/tar and GPG format as the updater, checksum/corruption check, isolated restore, deterministic business-row hashes and binary checksums, nonempty BAST/revisions/OCR fixtures. Reports elapsed time; it is not a production RTO or RPO guarantee.

## Required staging acceptance (not executed by PR)

1. Infra confirms DNS, trusted TLS chain and hostname, HTTPS redirect, allowed origins, network ACL, service resource headroom, runtime DB roles, secret rotation and scanner readiness. Never expose PostgreSQL, backend or OCR directly.
2. Deploy the exact reviewed commit to an isolated staging instance with synthetic or approved sanitized data. Do not run the production updater against integration. Test real browser SSO/passkey if configured, session revocation, unauthorized access, upload/scan, and AI privacy settings.
3. PMO verifies every module against the Sites v122 reference, including desktop/mobile, light/dark, navigation, errors, print/export and persistence. Compare screenshots and record any accepted deviations. The active UI intentionally preserves self-hosted data and RBAC rather than replacing them with the review API.
4. Review dependency/CodeQL results, approved DAST from staging only, actual load and resource metrics. Confirm ClamAV detects the approved harmless test fixture and fail-closed behavior is acceptable. No real customer data in CI artifacts.
5. Record owner-approved RPO/RTO, latest off-host encrypted backup and a successful restore against a separate environment using the real Debian GPG format. Quiesce application writes for a consistent database/file backup.
6. Obtain PMO, Security and Infra sign-off before proposing a separate release PR to main. The server timer follows main; merging integration alone is not deployment.

## Rollback decision

If build or backup fails before container replacement, keep current release. If startup/migration/health check fails, the existing updater retains the pending marker; stop the scheduler and inspect logs. Do not clear pending or downgrade schema blindly. If schema remains compatible, Infra can reselect the previous revision's retained images and validate health and access. If migration is incompatible, restore the pre-release backup into separate volumes, verify row/file integrity, revoke restored sessions and reconcile data loss against approved RPO before controlled cutover. Never overwrite or delete existing production volumes during a drill.

Record exact commit, test runs, screenshots, known deviations, backup timestamp, restore report and approvers in the release ticket. Any unverified gate stays pending. A successful CI run permits integration review, not automatic production approval.

## Usulan deviasi — C326 v107 (menunggu keputusan PMO)
- Archive melalui API self-hosted tetap diizinkan bagi PM pemilik proyek sesuai otorisasi lama. Sites v122 membatasi archive/restore kepada Super Admin dengan akses menu Proyek. UI archive/restore baru tetap khusus administrator. Tidak ada perubahan RBAC; keputusan penyelarasan API menunggu PMO.
- Proteksi khusus proyek Shockwave PMO ditunda sampai UUID resmi diberikan oleh release owner; tidak menggunakan pencocokan nama.
- Restore menolak konflik nama aktif (case-insensitive, trim) di transaksi tanpa migration atau unique constraint; restore ulang atas proyek yang sudah aktif tidak menambah audit log. Lock mengikuti jalur create/edit Sites. Jalur penulis legacy yang tidak memakai lock tersebut tetap di luar scope perubahan ini.

## C309 v87 — summary layout
- Adopt the v122 summary layout pattern for the real, ACL-filtered portfolio snapshot. Keep v111 BA yang dikejar (sum of positive per-project balances), all existing metrics and complete-scope target achievement protections; do not restore v87 BA bersih or demo data. Three primary metrics sit next to realization and pillar composition; remaining existing metrics stay in the same panel. Exact v87/v133 appearance remains pending Sites screenshots and UAT.

## G1 — Draft PR notes (menunggu konfirmasi tim)
- Corporate meeting archives are rendered from stored PostgreSQL snapshots. d6a3ff6 changes presentation only, not stored meeting/review data. The existing final-lock test rejects mutation/deletion, but there is no dedicated assertion comparing the final archive hash before and after reopening. Re-exported meeting documents can differ in formatting and hash; this is not evidence of a stored-data mutation.
- AI revenue reports and assistant-reports PDF/Word formatting remain unchanged pending team confirmation. G2 dashboard panels require Sites v133 screenshots S01–S07.

## G3 — C349 multi-select (Draft PR note)
- Logika multi-select diturunkan dari pola v122 dan rekap tim, perlu verifikasi dengan screenshot Sites v133. Disetujui release owner: OR dalam kategori, AND antarkategori, pilihan kosong tidak membatasi, reset menghapus semua pilihan; BAU mencakup Conclusion kosong dan Tanpa Conclusion tanpa mengubah nilai asli.
- Reference: sites-v122/packages/shared/project-list.ts selectProjectRows (OR membership for pillar/project IDs), sites-v122/apps/web/src/projects.tsx advancedEntries.every and clear (AND/reset). PortfolioFiltersPanel in project-portfolio.tsx was single-select; generalized behavior is an approved extension, not a verified v133 visual match.
- C360/C370/C372 remain pending screenshots S08–S11; native multi-select and inline reset are functional interim controls only, not the final floating card or advanced-grid design.

### Mandatory merge gate — G3 (Draft PR)
- UI filter C349 masih sementara (native multi-select, tombol reset biasa); WAJIB diganti sesuai Sites v133 (chip, searchable, kartu reset melayang) sebelum PR dinyatakan siap merge ke main. C358 replaces the native multi-select with searchable controls based on SearchableSelect; the inline reset and remaining visual layout are still interim. C360/C370/C372 require screenshots S08–S11 and visual UAT. This is a merge blocker, not merely a design suggestion.
- Searchable multi-select preserves selection across searches, supports keyboard selection, select all (all options in the category, independent of the search text) and clear all; existing single-select controls are unchanged. Exact visual parity remains unverified.

### C362 — Conclusion row indicator
- Reference: `workspace-app/sites-v122/apps/web/src/project-portfolio.tsx:15,201–207` (risk palette) and `workspace-app/sites-v122/packages/shared/project-portfolio-finance.ts:6,34–43` (ordered categories). Merah #B74149, Kuning #B56512, Hijau #16806A; v122 Tanpa Conclusion #697C94 is a legacy chart category, not an approved BAU row color.
- BAU (including blank and Tanpa Conclusion) and unknown categories use the existing neutral theme border token temporarily: **perlu screenshot Sites v133**. The row stripe is an interim adaptation of the v122 chart palette, not confirmed v133 row styling. Text Conclusion remains mandatory and the theme text/background colors remain unchanged in light and dark modes.

### C374b — Row activation and drawer routing
- Reference: `workspace-app/sites-v122/apps/web/src/projects.tsx:129,229–230`, function `Projects`, `openProject` and `renderDrawer` (C333 drawer pattern). The self-hosted snapshot uses the opt-in `DataTable.onRowClick` from C374a; clicking a row, project name or detail action goes through the same dispatcher. Enter/Space activate a focused row; nested controls retain their own actions.
- Linked rows resolve the exact operational project ID against the existing backend ACL-filtered project list and use the existing operational drawer. No name/code fallback, new endpoint, deep-link bypass, or RBAC change. Missing/inaccessible IDs fail closed. Existing protected project resource URLs retain backend ACL checks.
- Unlinked rows are visible only for admin/full-scope snapshot responses and open a financial-only workbook drawer, never an operational drawer. Non-admin snapshot results remain server ACL-filtered; frontend additionally excludes unlinked rows. No database migration.
- Regression coverage: opt-in activation and interactive descendants (C374a shared-foundation); linked and unlinked browser drawer routing, keyboard activation, nested control isolation, existing ordinary-user operational list, and direct protected operations-resource GET (authorized 200, unauthorized 403/404) in sites-assistant-smoke. Existing portfolio-snapshot integration ACL assertions remain in force.
- Drawer placement, width, animation and final visual parity: **perlu screenshot Sites v133**. Reuse existing drawer CSS without guessing new visual specifications.

### Sites v133 reference reconciliation — C362
- Staged sanitized reference commit 93a6b17, PR CI #113 and CodeQL #137 passed. Actual v133 source now supersedes v122 visual assumptions.
- C362: v133 `apps/web/src/project-portfolio.css:243–251` colors full table cells via theme tokens red-bg/amber-bg/green-bg at 72% (85% hover); BAU and unknown labels are untinted. Shared Conclusion aliases follow `packages/shared/project-portfolio-finance.ts:41–45`. No raw workbook mutation. Keep mandatory Conclusion text and existing authorization. Browser visual UAT still required.
- G4 C361: functionality exists, but v133 `projects.tsx:49–55,180–229,307` adds per-user persistence, searchable column picker and additional columns; not yet equivalent. C374 routing/security passed at 5aaaf34; retain existing ACL-safe linked/unlinked behavior; compare drawer layout separately. G2 and G3 visual gates can now be assessed against source; not automatically passed.

### C361 — Sites v133 column picker reconciliation
- Reference: `workspace-app/sites-v133/apps/web/src/projects.tsx:49–55,180–229,307`, `searchable-checks.tsx`, and `project-portfolio.css:200–238`. Adopt searchable checkbox picker, filtered select-all, reset and per-user local preferences. Snapshot and operational list have separate keys; mandatory identity, Conclusion (snapshot) and action columns remain reachable.
- Snapshot columns now include alias, customer, division, subpillar, dates, monthly recorded workbook values, status, billing, docs, sales, PM, owner and original note. Values come exclusively from ACL-filtered snapshot rows; monthly values are not relabeled as unpaid invoices. Operational list adds available canonical fields without borrowing snapshot-only data. Weekly notes separation and unavailable operational fields await the database/feature gap audit; no invented amounts or schema changes.
- Regression coverage: searchable selection, select-all on matching invoice columns, reload persistence, reset, retained identity/action, unchanged totals and existing ACL/browser checks. Visual UAT and remaining field parity pending.

### C374 — Sites v133 drawer visual reconciliation
- Reference: `workspace-app/sites-v133/apps/web/src/styles.css:337–414,1080–1084,1112`, `projects.tsx:417–550` and `project-portfolio.css:163–197`. Existing operational drawer already matches the 620px right-side full-height shell, mobile full-width layout, motion, identity, navigation and footer styles; existing monthly invoice styles also match. No duplicate changes to those rules.
- Workbook-only drawer now uses the same project identity/tag hierarchy, content motion and project footer class. Keep financial-only contents and admin/full-scope check; no linked routing, API, ACL, data or edit changes. The v133 preview's workbook operational edit and separate weekly-note persistence are outside this visual task and remain pending feature/data reconciliation.
- Browser regression asserts desktop and narrow viewport geometry, footer position, scrollable content, identity, operational navigation and captures workbook desktop/mobile/dark-mobile and operational desktop evidence. Existing ACL, keyboard, financial data and drawer isolation tests retained. Screenshot comparison against a rendered v133 reference remains a manual visual UAT gate; source alignment alone is not a pixel-perfect claim.

### C360 — Sites v133 active filter dock reconciliation
- Reference: `workspace-app/sites-v133/apps/web/src/projects.tsx:132–139,335–343` and `project-portfolio.css:239–242`. Fixed lower-right dock, active-choice count, removable chips, first three visible with expansion, and reset follow the staged reference.
- Snapshot dock uses only the existing ACL-filtered snapshot selections, with no change to OR/AND matching, totals, export, or access scope. Operational-only users get the equivalent dock for existing query/status/pillar filters. Finance-enabled users retain the operational table's original inline controls, avoiding two competing fixed docks. Existing inline snapshot reset remains reachable. No backend, schema, or RBAC changes.
- Browser regression covers four active values, expand, remove one, fixed positioning, reset, unchanged filtered totals, restored target achievement, and screenshot capture. Manual comparison with rendered Sites v133 remains pending. C370/C372 and dependent filter behavior are separate follow-up items.

### C370 — Sites v133 searchable multi-select reconciliation
- Reference: `workspace-app/sites-v133/apps/web/src/searchable-checks.tsx` and `project-portfolio.css:200–238`. Snapshot filters now use v133 active trigger styling, selection summary (one label or count), checkbox-style rows, partial selection indicator, and filtered select-all. Project-code searches retain code and name matching, with names visible as supporting text.
- Preserve the existing accessible combobox/listbox with ArrowUp/ArrowDown, Enter and Escape/focus restoration rather than replacing it with a less keyboard-efficient control. Single-select callers remain unchanged. Bulk selection is intentionally aligned to v133: only current matching options are affected; no matches means no bulk action. Explicit clear-all remains available.
- Existing OR/AND filtering, ACL-scoped options, financial aggregation, export and C360 dock are unchanged. Browser regression covers search matches, partial selection, bulk add/remove preserving other selections, summary, active styling, empty search, keyboard and screenshot capture. Visual UAT pending; C372 layout and dependent filters remain separate.

### C372 — Sites v133 advanced filter layout and dependencies
- Reference: `workspace-app/sites-v133/apps/web/src/project-portfolio.tsx:60–88`, `projects.tsx:63–77,277–294`, `project-portfolio.css:5–18,137–142`. Snapshot quick project/pillar controls stay visible; the three advanced fieldsets collapse, show active category count, and stack on narrow viewports. Existing labels and reset controls retained.
- Self-hosted ProjectRow has no pmUnit mapping. PM options therefore use the selected workbook division and owner fields from ACL-visible rows, rather than assuming v133's PMO unit mapping. Invalid PM picks are pruned on dependency changes, including dock removal; selecting owner clears and hides Sales as in v133. Exact organizational PM-unit parity requires a separate approved data-model reconciliation. No schema, RBAC, backend, export or aggregation changes.
- Regression covers collapsed/expanded layout, PM pruning with distinct fixture divisions, owner/Sales dependency, preserved filtering when collapsed, reset and mobile grid. Existing filter, export, financial and ACL assertions retained. Manual visual UAT remains pending.

### G2 — Collection risk donut chart v133
- Reference: staged `project-portfolio.tsx:371–440` and `project-portfolio.css:208–232`. Adds ring, category cards, accessible toggles and responsive styles. Uses only authorized snapshot rows and positive per-row outstanding balances with BigInt; unknown amounts excluded and disclosed. Conclusion is authoritative workbook data, not inferred invoice age. No preview/demo data.
- Chart scope follows current filters, chart selection narrows rows, summary and export; corporate achievement suppressed during drill. Reset, dock removal, period/revision change clear drill. Tests cover positive balance versus overpayment, unknown classification, missing amounts, toggling, restored totals and screenshot capture. Existing ACL assertions retained. Manual rendered parity remains pending.

### G2.2 — Sites v133 monthly invoice chart
- Reference: `workspace-app/sites-v133/apps/web/src/project-portfolio.tsx:101–150,265–276` and `project-portfolio.css:64–83,103–112`. Adds a 12-month responsive chart with positive/negative bars, zero baseline, month labels, recorded Rupiah amounts and percentages. Amounts are summed from authorized workbook snapshot rows using BigInt; Number is used for plot geometry only. Missing remains unknown; explicit zero remains zero. Percentages use the complete positive net contract-minus-actual denominator, truncated to two decimal places; unavailable or non-positive denominators display a dash. Chart title deliberately does not assert that recorded invoices are unbilled without evidence. Existing monthly forecast table and financial semantics retained.
- Selecting a month narrows results, totals and export to rows with nonzero recorded amounts in that month; risk and month drill selections are mutually exclusive, preserving the v133 single-drill model. Dock removal, reset and snapshot change clear the selection. Corporate target achievement remains suppressed under chart drill. No backend, schema, RBAC, ACL or deployment changes.
- Browser regression covers positive, negative, zero, missing, net-balance share, incomplete denominator, drill switch, filtered export, reset, and responsive layout, with desktop/mobile evidence capture. Visual UAT against rendered v133 remains pending.

### G2.3 — Sites v133 pillar and subpillar composition
- Reference: `workspace-app/sites-v133/apps/web/src/project-portfolio.tsx:90–99,174–204` and corresponding choice, track, pillar card and container styles in `project-portfolio.css`. Shows counts and shares of authorized snapshot rows, parent-relative subpillar shares, theme tokens and responsive card layout. Existing revenue-based pillar summary is retained. Canonical pillar aliases resolved with existing domain helper; unmapped pillars and missing subpillars are explicitly included rather than dropped. Raw workbook values are unchanged.
- Drill selection is mutually exclusive with risk and monthly invoice choices; filtered totals, table and export remain consistent. Dock removal, reset and snapshot change clear drill; corporate target achievement suppressed while drill is active. Browser regression added for counts, parent shares, missing/unmapped values, drill switching, filtered export, dock removal and responsive screenshots. Rendered v133 visual UAT remains pending. No backend, database, RBAC, ACL or deployment changes.

### G2.4 — Sites v133 operational status dashboard
- Reference: staged `project-portfolio.tsx:152–172,205–234` and operational KPI/bar styles in `project-portfolio.css`. Three cards show project status, billing status, and document completeness with featured percentage, category counts, stacked bar and accessible drill choices. Reads authorized workbook snapshot fields 24–26; labels normalized for known status/billing/document aliases, unknown and missing retained. Snapshot status is explicitly distinguished from current live operational status; raw source unchanged.
- Single active drill across all four charts; drill narrows totals, rows and export, suppresses corporate achievement and is cleared by reset, dock removal or snapshot change. Regression covers normalization, unknown/missing/zero code, proportions, drill switching, filtered export, mobile layout and member-visible scope. Rendered visual UAT pending. No backend, schema, RBAC, ACL or deployment changes.
