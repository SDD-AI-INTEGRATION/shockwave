-- Existing non-PMO-special roles follow the two selectable data rules.
-- Staff PMO retains its explicit membership-only policy.
UPDATE access_groups
SET data_scope='pm_sales',version=version+1
WHERE pmo_authority<>'staff' AND data_scope IN ('assigned','department');
