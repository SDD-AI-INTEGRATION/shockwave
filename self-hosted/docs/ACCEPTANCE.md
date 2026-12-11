# Sites v133 acceptance and known differences

This guide preserves the Phase 5 comparison recorded on 2026-12-11 (Asia/Jakarta), implemented in [PR #67](https://github.com/SDD-AI-INTEGRATION/shockwave/pull/67) from baseline `b4323ef2558f6ea44bf6a16af1bfdca6af5ff259`. Use it for reference provenance, reproduction steps and explicit differences. Read the selected commit's checks for its actual validation status. Earlier phase reports remain available in Git history.

This phase compares the original published application logic with the current server-backed application using controlled synthetic business data. It records matched behavior, intentional production differences and remaining business acceptance dependencies separately. A successful synthetic run establishes the tested contract; it does not establish byte-identical deployment, universal visual identity or production-data UAT.

## Reference provenance

The supplied `Shockwave-PMO-Published-v133-Complete-Handoff(1).zip` was materialized and verified with SHA-256 `d3ee7dd13704b1783beab9f93f608be8830c3fd08209cf09adb918253786f28d`. Archive CRC validation passed. Its metadata identifies source commit `def87cdf2d2556a78178f790c91b386a264ec280` and successful publication on 2026-12-09 at 16:58:44 WIB.

The retained `workspace-app/sites-v133` directory contains later adaptations and is not itself the original oracle. `workspace-app/scripts/prepare-v133-acceptance.mjs` reconstructs 127 original application files from that retained baseline and 33 pinned source deltas. It verifies both the retained base hash and the reconstructed original SHA-256 for every file. Every original hash was independently compared with the supplied archive. The manifest is `workspace-app/acceptance/v133/source-manifest.json`; application deltas are in `source-patch.json`.

The helper excludes the original `review.json`, `preview-master.json` and `seed.json`. Empty synthetic seeds replace them, and the browser harness supplies only generated acceptance identities and projects. The original ZIP, original account/business data, deployed `dist`, original lockfile and vendored ExcelJS distribution are not added to this repository. The generic Lesson Learned questionnaire and explicitly fictional document examples remain part of the original application source.

The reference build uses the installed audited dependencies. Original Zod imports resolve to the installed `zod/v3` compatibility entry point; the active application retains Zod 4. ExcelJS is rebuilt from the audited dependency graph. The existing equivalent generator-support probe adaptation is applied to avoid dynamic Function construction. These are explicit build adaptations: the reference is reconstructed original application logic, not the byte-identical published deployment. Generated reference output stays under `.generated/acceptance-v133*` and is not used by the production build.

## Defects corrected

| Area | Observed defect | Correction and regression |
| --- | --- | --- |
| Achievement percentage | Server display truncated Rp60 million / Rp137 million to 43.7%; the original formatter displays 43.8%. | Round exact integer amounts to the nearest tenth, halfway away from zero, before conversion for display. Tests include negative values and boundaries at a `10^40` target. Existing missing-value, limited-scope and invalid-target guards remain. |
| Lesson Learned order | The API filtered the shared workflow UUID scope but sorted it again by project name. | Preserve the UUID order supplied by the shared scope. PostgreSQL regression deliberately publishes Zulu before Alpha and checks authorized, empty and native-appended scopes. |
| Approval controls | The frontend discarded `access_group.approve`, so an editor could be offered finalization/issuance that the backend rejects. | Carry an explicit `approvalAccess` capability through session, password and passkey authentication. Grouped users require both edit and approval permissions. Meeting, assignment and Lesson Learned controls show the reason and guard the action. Draft editing remains available to editors. Backend policy is unchanged. |

Administrator and legacy ungrouped editor behavior are preserved. Original preview users without the optional capability retain their original role behavior. Tests also verify that an omitted group approval or edit flag does not grant approval.

## Same-data comparison

The shared fixture in `self-hosted/scripts/phase5-parity-fixture.mjs` generates literal OOXML independently of either application's export implementation. Its base workbook has 34 columns, nonalphabetical Zulu/Alpha order, explicit dates, both weekly notes, a contract note, signed small monthly values and distinct project codes. Both real parsers receive the same bytes. The differential suite also feeds a newly generated self-hosted export back into both parsers and checks original source-byte immutability.

| Complete-data measure | Expected result in both implementations |
| --- | ---: |
| Contract portions | Rp120,000,000 |
| Actual revenue | Rp60,000,000 |
| Sum of positive remaining BA balances | Rp60,000,000 |
| December period forecast / invoice | Rp20,000,000 |
| Annual target | Rp137,000,000 |
| Annual achievement | 43.8% |

The base fixture's forecast after the September cutoff is Rp30,000,000 and projected revenue is Rp90,000,000. These are different measures from the positive BA balance. Amounts are compared in full Rupiah; formatted million-Rupiah values are presentation only.

`snapshot-phase5-differential.mjs` executes the real published parser, published financial helpers and published percentage formatter. A test-only bundling export exposes private parser/formatter functions without changing their bodies or the pinned source. Expected results are independent fixture constants, not values copied from the current implementation.

A separate 24-row workbook tests three pages, nonalphabetical names, filter-driven page reset and export of all filtered rows rather than only the visible page.

The browser comparison runs the reconstructed reference and the real Nest/PostgreSQL application on separate loopback origins. It uses separate browser contexts and a disposable database schema/storage directory. Original IndexedDB behavior is retained only inside the reference context. A publicly known synthetic preview login bootstraps role accounts through the original worker's account API; the real backend uses random fixture passwords and its existing Argon2 implementation. The harness does not implement legacy password hashing. Operational identifiers are compared by workbook code; production UUIDs are never replaced with preview identifiers. Screenshots and machine-readable evidence use synthetic data only.

Direct inspection of the paired desktop dashboards and mobile drawers confirms shared navigation, typography, project identity and the tested financial values, while also showing visible presentation differences. The server dashboard includes period/revision selection and source context, uses explicit `juta` suffixes, and arranges some summary measures differently. Its linked drawer separates current operational details from historical workbook facts, adding content and vertical scrolling. These are recorded presentation differences, not a pixel-equivalence pass. The original preview drawer also has an Excel badge and combines some fields that the server distinguishes by source. Production whole-contract and master-unit fields are separate operational data and are not inferred from the workbook's annual contract portion.

At the tested 1440 × 1000 viewport, the original active-filter dock obstructs its filtered Next-page button. The reference transition therefore uses normal keyboard focus and Enter, retaining exact second-page row assertions. Self-hosted passed an unobstructed center hit-test and an ordinary pointer click. The result JSON records this original-reference pointer limitation; no forced click, reference CSS modification or current layout workaround is used.

## Differences retained explicitly

| Behavior | Original published v133 | Self-hosted contract retained |
| --- | --- | --- |
| Incomplete financial rows | A missing contract or actual can exclude a row from complete-finance aggregates; missing monthly values may become zero. | Independently known amounts remain counted. Unknown values stay distinct from zero; incomplete actuals suppress corporate achievement. |
| Reporting period | BA compares January–November, January–December and December; some other calculations use the original November 2026 preview period. | BA compares the cumulative amount through the previous month, the cumulative amount through the selected report month, and that month alone. December therefore matches the original November/December comparison. January has no prior period and shows an unavailable, disabled choice. The selected workbook year/cutoff still controls future-month forecasts. |
| Reimport | Existing preview project metadata can be overwritten and hidden projects can be unhidden automatically. | Preserve operational ownership, memberships, payments and metadata. Identity/name conflicts and archived identities require explicit resolution. |
| Scope order | Workbook membership filters the global preview insertion order. Editing weekly notes replaces and appends the edited preview record, which can change that order after reload. | Phase 4 establishes workbook ordinal order, followed by native additions. All active module selectors must follow it. The browser test asserts each implementation's exact order and equal business membership; it does not sort away this difference. |
| Lesson Learned / MOM | Lesson catalog includes all current preview projects; MOM has no rendered project picker. | New bindings use the active workflow scope intersected with ACL. MOM has an active picker; saved historical documents remain available. |
| Permissions | Preview menu/edit roles do not model the production project ACL, separate finance permission or separate approval permission. | Real sessions, UUIDs, project access, finance redaction and approval checks remain enforced. Compare matched effective capabilities; test extra production restrictions independently. |
| Meeting carry-forward | Earlier preview meetings may include drafts and browser-local action state. | Carry forward accessible earlier final meetings and authoritative central action status. Done/cancelled actions do not carry forward. |
| Draft refresh before first integration | Native preview changes update existing draft queues even before workbook integration. | Preserve the pre-integration submitted-project subset contract. After integration, transactional scope reconciliation applies. Removing this distinction would expand saved drafts unexpectedly. |
| Publication/history | Browser-local workbook state is mutable. | Screened originals, historical snapshots, explicit operational integration, audit records and final documents retain their separate lifecycles. |
| Protected preview project | Original worker inserts and protects preview P009. | Do not invent a production row or infer protection by name. G5.8 still needs the official operational UUID. |

The sparse-data differential cases deliberately assert both outcomes. For example, adding a Rp20 million contract with unknown actual and Rp2 million December value to a complete Rp100 million / Rp60 million row produces original contract Rp100 million and achievement 43.8%, versus self-hosted contract Rp120 million and unknown achievement. Both invoice calculations remain Rp22 million. Adding a known Rp5 million actual with unknown contract retains that actual on the server. An entirely blank monthly series remains unknown on the server even when the preview forecast becomes zero. These cases must not be reported as exact parity passes or silently changed to match the preview.

## Dashboard period comparison

The BA chart labels, totals and drill-down membership use the same reporting-period windows: previous cumulative, current cumulative and current month. Only rows with at least one nonzero recorded invoice in the chosen window match the drill, including credits and offsetting monthly entries. Unknown amounts remain distinct from recorded zero; all amounts retain exact integer Rupiah arithmetic. This dashboard comparison does not change the full twelve-month invoice chart, annual target, future-month forecast or immutable workbook values. Active linked project status follows current operational data, while historical project status, billing and document categories retain their report provenance.

## F1–F2 project list and import revision

The active dashboard has one project table. It combines the authorized report rows with authorized projects in the current workflow that are not already linked by UUID. Manual additions and operational Excel imports return to this list, clear stale filters and open the page containing a newly created UUID while preserving sorting and page size. Projects outside the current workflow are not reintroduced from the broader authorized catalogue. That catalogue still supports access to saved documents and linked historical details. When no active report is visible, the current project list remains available; historical revisions can be selected separately and never receive new project rows.

Projects without report coverage display **Belum tercakup laporan** and unknown report amounts. Their operational Rupiah values are not copied into annual contract portions, workbook revenue, invoices, BA or target achievement. Financial charts, original workbook detail and **Data laporan (.xlsx)** export use only actual report rows. The separate **Daftar proyek saat ini (Rupiah)** export contains authorized linked projects in the current visible result. Both exports preserve their own units and all filtered rows across pagination.

Both Master Project template entry points call the same generator: the 34-column **Data proyek** sheet, report year and Rp juta units. The import dialog explicitly distinguishes **Master Project (Rp juta)** from **Proyek operasional (Rupiah)**. The latter retains its 14-column **Proyek** sheet and native validation. Selecting the wrong format produces a format error rather than silently switching parsers. Master import initializes the cutoff from the active report when the year matches; otherwise the user must choose the cutoff month before publication preview. Original-file screening, preview confirmation, optional UUID integration and version checks remain required.

The Phase 5 browser harness records these self-hosted workflow regressions separately from the seven original differential comparisons. It checks manual/native additions, unchanged financial totals and source bytes, exact export membership, raw Rupiah preservation, matching Master templates, active cutoff and immutable historical membership. Shared tests also reject synthetic project rows at the financial workbook export boundary. Check the proposed commit's CI for the actual results of this revision.

## Reproduction and evidence

With the repository's supported Node version and installed locked dependencies:

```sh
cd workspace-app
node --test tests/shared-foundation.mjs
npm run build:self-hosted
npm run build:acceptance-v133
cd ../self-hosted
npm run typecheck
npm run build
npm test
node scripts/sites-assistant-smoke.mjs
node scripts/phase5-parity-smoke.mjs
```

Database commands require `DATABASE_URL` pointing to a disposable test database, and the browser commands require the repository's Playwright Chromium installation. The browser harness creates its own isolated schema and storage; it does not connect to a production Site or SDD server. Test-only scanner fixtures exercise the existing upload protocol without changing production malware-screening behavior.

Local validation recorded during Phase 5 established 80/80 backend tests on fresh PostgreSQL 18.7, including absence of pgcrypto before concurrent migration initialization, and 46/46 shared tests with zero failures or skips. The active frontend and reconstructed reference builds passed. After a temporary Chromium runtime was made available outside the project dependency trees, the complete browser comparison passed with 7 comparison groups, 2 production-protection groups, zero browser errors and 32 screenshots. The checked evidence manifest hash matches the reconstructed reference. Local browser execution used Chromium 158.0.8127.0 with the harness's existing launch arguments. These are historical results for that phase; each proposed commit requires its own supported Node/Playwright CI results.

The existing PR workflow now builds the pinned synthetic reference and runs the Phase 5 comparison after the existing deployed-UI regression. It uploads `shockwave-phase5-parity-evidence` alongside the existing visual evidence, with seven-day retention. The current PR/check-run URLs and observed outcomes belong in the PR description so each result remains tied to its tested commit. Existing CodeQL, capacity, dependency, secret, image, restore and aggregate security checks remain required.

## Historical audit reconciliation

Earlier audit documents are chronological evidence, not a current unresolved-bug list. A1 original-workbook reconciliation, A2 stored-workbook recovery verification, A3 active-workbook weekly-note fallback and A4 real-XLSX round-trip regressions were implemented after the original G5 audit. Phase 4 also added final/memo hash preservation and cross-module integration regressions. Their earlier “pending CI” wording applies to those historical candidates.

The absence of the original security gate in the early handoff inventory is also historical: the current baseline includes the aggregate gate and three image scans. A passing check does not establish repository ruleset configuration, production recovery or a current deployment. Consult the current commit's checks and actual environment evidence.

## Remaining business acceptance dependencies

The original handoff intentionally excludes runtime business data and secrets. Synthetic comparison therefore does not establish that the actual SDD dataset, deployed screen or organization/master mappings match the old hosted Site. Authorized real-workbook reconciliation, PMO review of the explicit differences, deployed desktop/mobile UAT and infrastructure recovery/release sign-off remain separate. G5.8 remains deferred until a verified operational project UUID is supplied. Follow the [business UAT guide](UAT.md) and [Debian deployment guide](../deploy/debian13/README.md) for environment acceptance and release procedures.
