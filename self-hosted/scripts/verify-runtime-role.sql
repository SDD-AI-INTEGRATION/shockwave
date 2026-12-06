-- Run against the migrated application database as a dedicated role administrator.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE shockwave_runtime;
DO $$
BEGIN
 IF has_table_privilege(current_user,'schema_migrations','UPDATE') THEN RAISE EXCEPTION 'migration metadata writable'; END IF;
 BEGIN
   CREATE TABLE public.shockwave_acl_probe(i int);
   RAISE EXCEPTION 'runtime unexpectedly allowed CREATE';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   DROP TABLE public.schema_migrations;
   RAISE EXCEPTION 'runtime unexpectedly allowed DROP';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
