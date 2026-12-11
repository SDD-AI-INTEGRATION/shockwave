# Master Project integration — v133
Baseline: main 540fe5af6515394728e73a5bd1e05058e366528d (PR #62), production previously verified at 5a9980e.
Reference: Sites def87cdf review-api.ts workbookProjectIds, portfolioProjects, syncDraftMeetingProjects and project import, workbook-migration.ts, project-workbook.ts. Preserve existing PostgreSQL identities and financial/ACL boundaries rather than copying browser preview persistence.

## Publication modes
Default is snapshot-only, unchanged for existing users/clients. Administrators can explicitly enable operational integration in Impor Excel. Preview resolves exact normalized codes and prior immutable snapshot UUID links. Same-name/different-code candidates show the actual code and UUID and require explicit additional approval. Ambiguity, archived identities, conflicting history, duplicate names or invalid new-project fields block integrated publication. New records retain the workbook code and create one stable PostgreSQL UUID. Master references require a unique active match; unresolved values are reported. The uploader is the ACL owner; a master PM is not an access grant.

The authenticated preview hash binds the workbook, active revision and full reconciliation plan. The screened original workbook must match the preview. Recompute the plan with publication/master locks and a projects write-excluding lock before any changes. Project creation, UUID links, active publication and audit commit together. Failures roll back SQL and retain prior revision; existing file compensation applies. No JSON-only import can opt in. No automatic archive, rename, reassignment, financial overwrite, migration or existing-project update. Yearly contract portion is not the overall contract value. Existing weekly-note overrides and original workbook bytes remain unchanged.

## Acceptance
Backend integration covers preview without mutation, explicit alias approval, stale-plan rejection, UUID retention, preserved existing values, master metadata versus ACL, conflict rollback and original workbook integrity. Browser smoke covers integration checkbox, preview, publish and workspace refresh. CI must pass before merge. No production data or credentials used.

## Remaining parity
This is the safe identity/link foundation, not complete unification of dashboard or project scope. No existing-project field overwrite, global list filtering, draft-meeting synchronization, historical data migration or actual production import is authorized by this PR. Dashboard/table/weekly-note export and module parity follow separately. Production workbook reconciliation and user acceptance are still required. Missing G5.8 protected-project UUID remains deferred.
