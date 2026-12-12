ALTER TABLE projects ADD COLUMN owner_department_id uuid REFERENCES master_units(id) ON DELETE RESTRICT;
CREATE INDEX projects_owner_department_idx ON projects(owner_department_id);

CREATE FUNCTION project_owner_department_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE lower(btrim(value)) WHEN 'sls' THEN 'slg' ELSE lower(btrim(value)) END
$$;

CREATE FUNCTION fill_project_owner_departments(publication uuid) RETURNS void
LANGUAGE sql AS $$
  WITH owner_codes AS (
    SELECT DISTINCT ON (r.project_id) r.project_id,
      project_owner_department_key(coalesce(e.fields->>'department',r.source_values->>29)) AS code
    FROM portfolio_snapshot_rows r
    LEFT JOIN project_portfolio_edits e ON e.snapshot_id=r.snapshot_id AND e.project_id=r.project_id
    WHERE r.snapshot_id=publication AND r.project_id IS NOT NULL
    ORDER BY r.project_id,r.source_row
  )
  UPDATE projects p SET owner_department_id=d.id
  FROM owner_codes c JOIN master_units d ON lower(btrim(d.code))=c.code
  WHERE p.id=c.project_id AND p.owner_department_id IS NULL
$$;

SELECT fill_project_owner_departments(snapshot_id) FROM portfolio_active_publication WHERE singleton;
