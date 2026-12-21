-- Capture the effective RBAC scopes immediately before 031 changes them.
-- migrate.ts runs all pending migrations in ONE transaction on ONE connection.
-- The snapshot is transaction-local and is discarded at COMMIT/ROLLBACK.
CREATE TEMP TABLE _rbac_scope_before_031
ON COMMIT DROP AS
SELECT id, data_scope, version FROM access_groups;
