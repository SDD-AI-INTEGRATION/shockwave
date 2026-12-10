# Published Sites v133 handoff — parity inventory

Status: draft candidate, not full-parity acceptance or deployment approval.

Source: supplied published handoff ZIP; Sites publish succeeded 2026-12-09 16:58:44 WIB at source commit `def87cdf2d2556a78178f790c91b386a264ec280`. ZIP SHA-256: `d3ee7dd13704b1783beab9f93f608be8830c3fd08209cf09adb918253786f28d`. ZIP CRC validation passed; 213 entries, including 68 dist files. The handoff reports passing three suites on its original build, not a new test of this branch. No runtime data, credentials, review seed, dist archive, or original ZIP is published by this change.

Baseline: main `01dc56bdc1076a2da42d3d11105565adfd261956`.

## Frontend blob inventory

Compared all 61 handoff files in apps/web/src using Git blob SHA-1 against the two GitHub directories:

| Target | Identical | Different | Missing same-name path | Additional files |
| --- | ---: | ---: | ---: | ---: |
| workspace-app/sites-v133/apps/web/src | 42 | 19 | 0 | 2 |
| workspace-app/apps/web/src | 31 | 26 | 4 | 17 |

Different active files: account.tsx, assistant-mom-word.ts, assistant-reports.tsx, bast.tsx, corporate-target-settings.tsx, document-logo.tsx, executive-memo.tsx, lesson-learned.tsx, main.tsx, master-settings.tsx, meetings.tsx, modules.tsx, mom-editors.tsx, passkeys.tsx, project-fields.tsx, project-import.tsx, project-workbook.ts, projects.tsx, review-ready.ts, risk-register.tsx, search-select.tsx, searchable-checks.tsx, styles.css, ui.tsx, weekly-logbook.tsx, workspace-settings.tsx.

Missing same-name active files: project-import-history.tsx, project-migration.tsx, project-portfolio.css, project-portfolio.tsx. Existing server-backed components may implement equivalent behavior; filename/hash mismatch is not proof of missing functionality.

Retained reference differences: account.tsx, assistant-files.ts, assistant-mom-word.ts, bast.tsx, document-export.tsx, document-logo.tsx, floating-popover.tsx, lesson-learned.tsx, main.tsx, meetings.tsx, modules.tsx, mom-document.tsx, mom-editors.tsx, passkeys.tsx, project-fields.tsx, risk-register.tsx, weekly-logbook.tsx, workspace-settings.tsx, workspace-workbooks.ts. Preserve security fixes and distinguish source adaptation from UX drift.

## Candidate changes

- Correct preview build and reference test selection from sites-v122 to sites-v133. The self-hosted mode still builds the server-connected UI and excludes review-api.js. No rollback of dependency overrides, CSP or security controls.
- Place the existing workbook download menu in the Proyek page header, matching the published reference. Keep the distinct authorized operational export in the operational list header for finance-enabled users; users without finance access keep their original export action. This preserves both existing export paths and does not unify data sources or invent new features.
- Extend the existing browser test to assert one workbook download control in the page header, preserve the operational export, and exercise existing filtered workbook and template download flows in the new location.

## Release blockers

- Full visual and functional parity across all modules and roles is still unverified. Review the inventory at component and behavior level. Do not blindly replace production UI with the review worker or browser-local storage. Retain independent workbook and operational lifecycles.
- Original Shockwave security gate is on unmerged PR #20, workflow run 47631090101; OCR HIGH/CRITICAL scan and aggregate gate failed. Main currently does not contain that aggregate gate. No security checks or workflow rules are weakened by this candidate. Integrate/remediate the original gate separately and require a passing result on the final release commit.
- Complete CI, CodeQL, capacity and restore verification, open-alert review, real authorized workbook reconciliation, role-based UAT and visual comparison before production deployment.
- No changes to PostgreSQL, schema, permissions, authentication, Docker, deployment scripts or scheduler in this candidate.

## Continuation — MoM export and master catalog refresh

Baseline: `b90a83b44f841d3e367a8ef1e62b701ca987a7ab` (PR #54 merged; PR CI, CodeQL and capacity workflow succeeded). Compared published handoff ZIP MoM sample and export to the retained v133 reference and active self-hosted frontend. Restore the same Internal/Pelanggan participant grouping, including the legacy ungrouped fallback; use existing shared parser and existing synthetic sample fields. Restore v133's master-change callback to refresh the authorized project catalog, retaining self-hosted navigation refresh. Added shared sample regression and browser regression that downloads the DOCX and verifies group/name ordering without an AI request, plus master update/catalog refresh assertions. No backend/schema/auth/ACL/production changes. CI pending on this continuation; full parity and original security-gate remediation remain open.

## Continuation — portfolio navigation and restore the security gate

Baseline: `8332ce63f53bd7f48bf8fe006d6d00f1959c10e2`, merged PR #55 (PR CI, CodeQL and capacity passed).

- Published handoff `apps/web/src/projects.tsx` selects a chart drill then focuses and scrolls to the result heading. Restore the same behavior in the server-backed snapshot view. The project picker displays the project name first with the immutable workbook code as its searchable secondary identifier. Retain selection, export, and access filtering keyed by code, not by name. Preserve independent operational project lifecycle.
- Published handoff `apps/web/src/project-portfolio.css` keeps the project name column visible in the horizontally scrollable table. Apply this to the workbook table with sticky header and opaque/tinted cells. Add regression assertions for actual browser focus, picker name/code behavior and sticky scrollable table. No new user features, financial computations or permissions.
- Bring the previously authored PR #20 aggregate security gate into the existing main PR CI workflow without dropping existing jobs, tests, audits, or triggers. The copied Gitleaks scan, locked-dependency audits, and original Trivy application/OCR HIGH/CRITICAL scan use fail-closed results; no ignores or scanner bypasses. The old synthetic encrypted backup restore/prune test is isolated under tests/security-gate with explicit CI fixture-only guards; production backup/recovery/deployment scripts are unchanged. Existing capacity workflow and its actual synthetic application DB restore remain in place.
- Prior PR #20 OCR scan failed on its old branch/image; this candidate scans the actual current bookworm-based image. The current outcome is unknown until CI runs. No claim that old findings are fixed. Main ruleset currently enforces CodeQL and code quality but does not list the aggregate required status check. After gate availability, an authorized GitHub administrator must require the exact check `Shockwave security gate` on the main ruleset. Do not merge/deploy while any check fails, is missing, or remains pending.
- No backend, PostgreSQL schema, API, authorization, Docker image definition, scheduler, or production changes. Full parity, real-workbook UAT and production deployment remain open.

## PR #56 scan remediation candidate

Evidence: workflow 48525252766, application artifact 16395190803, OCR artifact 16395290785, and previous OCR artifact 15979787261 from PR #20. Application scan: 31 findings (22 from npm-private tar 7.5.22, nine OS findings without FixedVersion). OCR: 142 (137 Debian 12 package findings without FixedVersion, five Python findings on older third-party SBOM entries). Actual installed Python distributions in the build log and filesystem metadata were msgpack 1.2.4, setuptools 84.2.1, urllib3 2.8.0; older SBOM entries came from the base layer and have no file path. Do not suppress or delete SBOM evidence.

- Restore the previously scanned Alpine application build/runtime digest from PR #20; upgrade OS packages, exclude build-only npm and use direct Node entrypoints for both services. Native addons must be built and run on the same libc. Keep the existing PostgreSQL image, volumes, auth, permissions and deployment scheduler.
- Upgrade OCR base to Debian 13, retain PaddleOCR/PaddlePaddle/ClamAV, check dependency resolution and actual patched Python package versions, remove only build-time pip and its bootstrap installer. Do not edit scanner findings or remove SBOM metadata. The earlier Debian 13 scan on December 6 reported 103 OS findings without FixedVersion: changing the base is a remediation candidate, not proof of a clean OCR image.
- Rebuild and scan fresh images; verify runtime tools, Python imports and versions, retain all HIGH/CRITICAL findings as blocking, and expose exact CVE/version/status rows in logs. Preserve the capacity drill and both backup/restore tests. A fresh scan must determine whether OS findings remain; if upstream fixes are unavailable the gate stays red. No merge or deployment until clean scan and all regressions pass.
