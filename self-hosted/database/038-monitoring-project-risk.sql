-- Extend the optional snapshot suffix by one explicit Risk field. Existing data is unchanged.
ALTER TABLE portfolio_snapshot_rows DROP CONSTRAINT portfolio_snapshot_rows_source_extra_values_check;
ALTER TABLE portfolio_snapshot_rows ADD CONSTRAINT portfolio_snapshot_rows_source_extra_values_check CHECK(jsonb_typeof(source_extra_values)='array' AND jsonb_array_length(source_extra_values)<=3);
