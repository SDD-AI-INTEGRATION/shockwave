# v122 parity 02A: master directory

Scope: self-hosted admin directory and PostgreSQL CRUD; project catalog, project
reference foreign keys, migration of existing customer/sales labels, document
directory, corporate targets and shared UI consolidation are later PRs.
No existing accounts, projects, roles, or finance records are modified by migration.
Standalone PM/Sales entries do not create users or provide project permissions.

Migration 009 is additive; apply only through the existing migrator. The runtime
role uses existing default table privileges (verify in isolated staging).
For rollback, revert the app commit and retain the additive tables and data.
The optional rollback SQL refuses to drop populated tables; run only on an
isolated database after checking backups. It is outside the automatic migrations.

Validation: existing PR CI runs all backend tests against PostgreSQL and retains
zero skipped tests, npm audit, browser regression and CodeQL. New tests cover
anonymous/non-admin access, origin, duplicates, account roles, inactive unit,
reference protection, persistence, CRUD and audit. No fixture master data is seeded.
Do not deploy or merge into main from this branch. Require green CI before merge.
