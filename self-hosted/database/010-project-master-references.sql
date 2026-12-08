-- Preserve legacy text snapshots and authorization manager_id.
-- Composite foreign keys enforce that each reference points to the correct master kind.
ALTER TABLE master_entries ADD CONSTRAINT master_entries_kind_id_unique UNIQUE(kind,id);
ALTER TABLE projects
 ADD COLUMN master_pm_id uuid,
 ADD COLUMN master_customer_id uuid,
 ADD COLUMN master_sales_id uuid,
 ADD COLUMN master_pm_name text NOT NULL DEFAULT '',
 ADD COLUMN master_pm_kind text GENERATED ALWAYS AS ('pm'::text) STORED,
 ADD COLUMN master_customer_kind text GENERATED ALWAYS AS ('customer'::text) STORED,
 ADD COLUMN master_sales_kind text GENERATED ALWAYS AS ('sales'::text) STORED,
 ADD CONSTRAINT projects_master_pm_fk FOREIGN KEY(master_pm_kind,master_pm_id) REFERENCES master_entries(kind,id) ON DELETE RESTRICT,
 ADD CONSTRAINT projects_master_customer_fk FOREIGN KEY(master_customer_kind,master_customer_id) REFERENCES master_entries(kind,id) ON DELETE RESTRICT,
 ADD CONSTRAINT projects_master_sales_fk FOREIGN KEY(master_sales_kind,master_sales_id) REFERENCES master_entries(kind,id) ON DELETE RESTRICT;
CREATE INDEX projects_master_pm_idx ON projects(master_pm_id);
CREATE INDEX projects_master_customer_idx ON projects(master_customer_id);
CREATE INDEX projects_master_sales_idx ON projects(master_sales_id);
