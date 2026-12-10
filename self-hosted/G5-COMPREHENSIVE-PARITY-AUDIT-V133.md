# G5 comprehensive regression & parity audit — Sites v133 / self-hosted

Audit date: 2026-12-10 (Asia/Jakarta).
Audited branch: `release/v122`, commit `53649c260cae7a4f9a87f5c49301497bcfbf98c6`, tree `52f98cb1cad9964a8c25eecfb54b0abefe7da899`.
Pre-G5 baseline: `dec221a1e4427f1a953fce69e9471f9b3d7fb496`.
Observed main: `021184fdbc516635f9d2442dd0c74a242ef52d3e`. Main was not changed.
Reference: retained Sites v133 under `workspace-app/sites-v133` and prior comprehensive parity audit blob `115577cb05f0e17bdd4a71bd7d7bd7e469ead8ae`.

## Decision

**Conditional technical acceptance, not production release approval.** All 10 implemented G5 items have a green integrated push CI at the audited commit. G5.8 is intentionally deferred pending the official operational UUID. Functional regression evidence is not proof of full visual parity, successful disaster recovery, or absence of security findings. Keep the reporting workbook independent of the operational project lifecycle, as previously approved.

## Verified CI evidence

- [Shockwave PR CI 48457572168](https://github.com/SDD-AI-INTEGRATION/shockwave/actions/runs/48457572168): both jobs succeeded. PostgreSQL test log: 54 tests, 54 passed, 0 failed, 0 skipped. Backend/frontend build, typecheck, dependency audit gate, deployed workspace Chromium regression, shared foundation, legacy Sites build/tests and workspace build succeeded.
- [CodeQL Advanced 48457572186](https://github.com/SDD-AI-INTEGRATION/shockwave/actions/runs/48457572186): JavaScript/TypeScript and Python analysis jobs succeeded. Open code-scanning alerts were not independently enumerated; workflow success does not establish zero findings.
- [Synthetic visual evidence 16359997687](https://github.com/SDD-AI-INTEGRATION/shockwave/actions/runs/48457572168/artifacts/16359997687): artifact upload succeeded. No independent visual inspection of the downloaded screenshots was performed during this audit.
- Recursive Git trees at pre-G5 and audited HEAD were non-truncated: 42 changed/new blob paths, no deleted paths. Migration changes are additions 015, 016 and 017; existing migrations retained. No changed Docker/Compose, nginx, env, updater, auth, rate-limit implementation or PR CI/CodeQL workflow paths. No staged Sites v133 files changed. Shared upload screening/storage and explicit G5.9 archive authorization are scoped implementation changes, not a change to the role definitions or security gate.

## Item-by-item audit

| Item | Evidence at audited HEAD | Disposition |
| --- | --- | --- |
| G5.1 Master Project | Super Admin history endpoint, Settings tab, uploader/cutoff/revision/count/status, loading/empty/error state; API and browser tests. | Implemented, CI passed. |
| G5.2 Original file | Screened, bounded XLSX upload; checksum/size, storage metadata, quota, admin-only download, malware and stale-revision tests. Original byte equality tested. | Implemented, CI passed; A1 and A2 remain. Legacy JSON-only records lack original bytes. |
| G5.3 Weekly notes | UUID-based additive table; legacy single note and split source mapping, field-level baseline conflict, explicit empty value, separate operational edit/export, ACL and historical preservation. | Implemented, CI passed; A3/A4. |
| G5.4 Rollover | Server preview, token bound to caller/candidates, shared transaction lock, 409 stale/replay, audit, origin and ACL, filters independent, no archive mutation. | Implemented, CI passed; no automatic scheduler added. |
| G5.5 Publication | Single active reporting pointer, prior active and per-cutoff comparison, confirmed-row token, atomic publication, stale cross-cutoff rejection, 32/33/34-column persistence, populated-upgrade regression. | Implemented, CI passed; A1/A3/A4. Legacy JSON-only appends do not replace active workbook. |
| G5.6 Linking/details | Exact code + normalized name at publication, persisted UUID, read-only workbook facts; no name-only fallback, membership grant, or automatic operational mutation. Archive suppression and restore-link tests. | Implemented, CI passed; explicit link/unlink workflow not authorized. |
| G5.7 PM unit | Master PM reference, account unit, legacy owner when assigned, ambiguity fails to resolve unlinked metadata; actual source co-occurrence fallback and ACL. | Implemented, CI passed; organizational mapping needs actual master-data UAT. |
| G5.8 Protected project | User's production query reported 67 projects but zero Shockwave/PMO name or code matches. No official UUID supplied. | Deferred, not implemented. No hardcoded P009/name, no fake production row. |
| G5.9 Archive RBAC | Admin check on DELETE before resolving project; admin-only archive list and restore; origin, owner/member/viewer/outsider and legacy ungrouped PM tests; state preserved. Existing 409 restore name-conflict and idempotence retained. | Implemented, CI passed. |
| G5.10 Revenue narrative | Rp juta presentation in narrative/PDF/Word; exact full Rupiah in Excel, scope and recorded/estimated distinction, deterministic report without external AI request. | Implemented, CI passed; actual financial reconciliation remains UAT. |
| G5.11 Corporate meeting archive | Final lock, API and memo deep equality, moderator UUID, version conflicts, subsequent carry-forward. Original G5.11 hash criterion was not directly covered at audited HEAD. | Runtime implemented, CI passed. This audit adds the missing stored PostgreSQL SHA-256 regression (meeting row, ordered snapshot/review rows, separate memo), pending CI of the audit commit. |

## Open findings and release criteria

| ID | Priority | Finding and required verification/remediation |
| --- | --- | --- |
| A1 | High | The upload route scans and structurally validates the original XLSX; parsed JSON rows are separately schema-validated and preview-token-bound, but the backend does not independently reconcile the parsed cells to original workbook bytes. A caller with administrator access can supply structurally valid XLSX and different valid metadata. SHA-256 download verification checks bytes, not semantic reconciliation. Before financial production acceptance, implement or approve a documented server-side canonical parsing/reconciliation policy and test mismatched original/metadata rejection. Do not bypass screening, file limits, or quota. |
| A2 | High | Backup archives the storage directory and checks encrypted archive checksums, but `recover-backup.mjs` and `restore-drill.mjs` enumerate only `documents` storage references; neither verifies each `portfolio_snapshot_files` path, size and checksum. Restore drill can pass without proving every original workbook is usable. Extend isolated recovery verification and record RPO/RTO with Infra approval; do not change deployment scripts during this audit. |
| A3 | Medium | Current weekly-note source fallback uses the newest linked upload across revisions (including JSON-only historical appends), while the reporting active pointer changes only on screened original publication. Explicit saved notes are unaffected. PMO must confirm whether an unsaved weekly note should use the latest linked upload or the active workbook only; do not silently change policy. Regression should cover a later historical append after an active publication. |
| A4 | Medium | Full v133 split-note workbook import/export round-trip using a real XLSX in Chromium is not independently established by the green tests; backend 34-value persistence is covered. Exercise legacy and split-note formats, optional contract notes, cutoff changes, stale preview, original checksum, re-export, and weekly note fallback together in staging with approved sanitized input. Confirm parser/export header compatibility and whether a legacy single-note workbook with optional contract note is required. |
| A5 | Blocking dependency | G5.8 requires a verified official project UUID and approved database settings policy. Until then no special protection can be claimed. Either complete G5.8 in a separate gated commit or obtain explicit PMO/Security acceptance of deferral for release. |
| A6 | Release gate | Actual workbook reconciliation, visual UAT, code-scanning alert review, capacity and backup/restore drill, TLS/origin/session checks and sign-off remain unverified on a release candidate. |

## Follow-up and guardrails

1. Run PR CI and CodeQL on this audit commit. No new runtime behavior: only stored-archive hash regression and this audit report. The previous CI result applies only to the audited parent commit.
2. Treat A1 and A2 as production-readiness blockers unless explicitly accepted by authorized owners; A3/A4 need PMO review and regression coverage. Resolve or explicitly accept G5.8 deferral.
3. Perform staging UAT with sanitized, authorized workbook; compare Sites v133 vs self-hosted desktop/tablet/mobile and light/dark; reconcile financial totals and export formats; validate role matrix, scanner failure, recovery and capacity. Check GitHub Security open alerts and obtain PMO, Security, Infra and release owner sign-off.
4. Only then reconcile release/main on a separate release candidate, propose a draft release PR; no merge, deploy, force push, changes to production database, or scheduler changes here.

Sources: `self-hosted/PORTFOLIO-FINANCE-PARITY.md`; `self-hosted/backend/src/{portfolio-snapshot,portfolio-workbook,project-weekly-notes,project-pm-unit,administration,pmo-controller}.ts`; `self-hosted/backend/test/{portfolio-snapshot,portfolio-workbook,project-weekly-notes,project-archive,pmo,release-upgrade}.integration.test.ts`; `self-hosted/scripts/{sites-assistant-smoke,backup,recover-backup,restore-drill}.mjs`; `workspace-app/apps/web/src/{portfolio-snapshot,master-project-settings,projects}.tsx`; `workspace-app/sites-v133/apps/web/{review-api.ts,src/project-import.tsx}`; `workspace-app/sites-v133/packages/shared/workbook-migration.ts`.

## Remediation batch A1–A4 (pending push CI)

- A1: screened XLSX is independently parsed server-side using existing locked read-excel-file and saxen packages, after existing bounded ZIP validation. Only the selected Data proyek sheet/styles/shared strings are passed in a repackaged archive; formula/merged/error cells, unsafe relationships, excessive grid and malformed XML fail closed. Exact canonical year/row/typed cell values must match confirmed metadata or HTTP 409 occurs before writing snapshots/storage. Actual persisted values are server-derived. 32/33/34 columns supported. Compatibility bounds: 5,000 physical rows, 256 columns, 250,000 grid cells; no formula or merged cells on the data sheet. Original file bytes remain unchanged. Old JSON-only API is still historical, not active.
- A2: isolated local restore and recovery scripts share a workbook verifier for canonical UUID path, exact byte length and SHA-256; missing or tampered workbooks fail the drill, pre-015 backups report zero. PostgreSQL/local storage regression checks valid, modified and missing objects. Actual encrypted backup/restore on SDD infrastructure and any external S3 backup remain unverified.
- A3: for unsaved weekly notes, the active linked workbook row is preferred over later historical appends. If a project is absent from the active workbook or no active publication exists, retain newest linked historical fallback to avoid silently clearing operational notes. Explicit persisted values including blanks always win. This conservative policy is chosen for the requested remediation; PMO should review at staging.
- A4: add literal v122/v133 parser tests and Chromium publication/re-export/re-import of a real synthetic split-note + optional contract-note workbook, preserving both original byte checksums and historical source rows. Real sanitized production workbook reconciliation still requires UAT.
- No G5.8 UUID or production changes, no workflow/security gate or scheduler changes. This batch is a candidate until both push workflows pass. Capacity, actual isolated restore drill, visual UAT, open alert review, release owner sign-off and production approval remain separate.
- Remediation fix #1: PR CI run 48460588363 failed in two parser tests (53/55 passed; CodeQL 48460588405 passed). Saxen 11.2.0 builds its namespace matrix from explicit mappings, so the implicit standard XML prefix used by `xml:space` on valid Excel strings was missing. Register the reserved XML namespace; keep all malformed/unknown namespace warnings fatal. Add focused positive and negative namespace regression. No change to upload/AV/authorization/size limits or workflow gates.
