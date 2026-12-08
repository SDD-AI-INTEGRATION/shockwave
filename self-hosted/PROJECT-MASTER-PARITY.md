# Parity 02B: project master references

Migration 010 adds nullable, kind-checked foreign keys and a PM display snapshot.
It does not backfill, rewrite, or delete existing records. Legacy project text
and manager account behavior remain supported. Explicit master PM selections
never grant access: the existing ACL manager remains, or the creator is used
on new projects. Master changes do not rewrite historical project labels.
Inactive references are retained on existing projects but cannot be newly selected.
Existing documents can read a scoped directory; wiring v122 assignment and risk
forms and validating their stored snapshots is part of the document workflow PR.
Existing customer/sales legacy values remain supported; reconciliation/backfill
requires explicit review of actual staging data and is not performed here.
Rollback: revert application code and retain additive schema/data. Do not drop
populated columns. Test legacy client compatibility and backup restore in staging.
No production configuration or gate changes. All new test values are synthetic.
