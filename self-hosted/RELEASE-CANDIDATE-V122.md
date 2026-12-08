# Shockwave v122 RC1 — release candidate

Integration only. No production authorization. Baseline main 15b32d9944486ffb6d8adf0d69476cf11c16d85a; integration 5208d3db1fbad71f8b19f1fbc0bdd07e94cabb12. Comparison: 14 ahead, 2 behind; 73 changed files, +2588/-254 from merge base. All nine old migration files are byte-identical. Main's shared aliases, tests and CodeQL already exist in integration; keep main's zero-skipped matcher and integration's screenshot evidence.

## Changelog

1. Shared document and number contracts.
2. Master directory and project master references.
3. Versioned corporate targets and summaries.
4. Financial snapshots, filters, exports and access restrictions.
5. Document numbering, history, workflow validation and RBAC.
6. BAST persistence, versions and export.
7. Unified Sites visual controls and responsive UI; self-hosted API preserved.
8. Capacity, HTTPS, browser evidence and isolated GPG restore.
9. Populated legacy database upgrade test and release checklist.

## Database compatibility

009 Master Data; 010 Project Master References; 011 Corporate Targets; 012 Portfolio Snapshots; 013 Document Workflow & History; 014 BAST Persistence. Migration 013 backfills existing document hashes and risk numbering. Invalid lesson version/date data can block upgrade; remediate only with approved data correction, never silently delete legacy rows. The regression test reconstructs old schema, seeds synthetic users, access groups, project membership, progress, audit, risk and lesson records, checks atomic rollback, old row preservation, revision hashes, sequence continuity and idempotency. This is not a test of actual production data.

## Mandatory release gates (pending owner sign-off)

- [ ] Record exact RC commit, CI results, reviewed CodeQL findings.
- [ ] PMO manually compare Sites v122 and self-hosted UI for Projects, Master, Corporate Targets, Portfolio, Meetings, PM Assignment, Risk, Operations, MoM, BAST, Lessons, Assistant and Settings. Check desktop/mobile, light/dark, print, export and persistence; record accepted deviations.
- [ ] Staging rehearsal with approved sanitized or synthetic data; verify legacy row counts, migration, role access, TLS, DNS, SSO/passkeys if enabled, scanner, secrets and AI privacy.
- [ ] Infra confirms resources, runtime DB role, firewall and agreed maintenance window, backup retention, RPO/RTO.
- [ ] Quiesce writes for consistent DB/file backup; verify encrypted off-host backup and isolated restore.
- [ ] PMO, Security, Infra and release owner approve separate main release PR. No automatic deployment authorization.

## Rollout and rollback

Use [Debian guide](deploy/debian13/README.md) and [readiness checklist](RELEASE-READINESS-V122.md). Production updater tracks main: Infra must coordinate or suspend scheduled updates before approving a release PR. Retain previous revision images, record current/pending revisions and verify health. If build or backup fails before replacement, keep the current release. If migration or startup fails, preserve pending marker, stop scheduler and investigate. Never blindly downgrade the schema or delete production volumes. If schema incompatible, restore pre-release GPG backup into separate volumes, validate integrity, revoke restored sessions, reconcile data loss against approved RPO, and perform controlled authorized cutover. Resume writes only after health, authentication, authorization and document checks.

No actual staging/production access or deployment was performed for RC preparation.
