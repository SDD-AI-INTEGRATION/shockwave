-- Run using psql as the existing migration owner in database shockwave.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='shockwave_runtime') THEN
   CREATE ROLE shockwave_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
 END IF;
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='shockwave_ocr') THEN
   CREATE ROLE shockwave_ocr LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
 END IF;
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC',current_database()) \gexec
GRANT USAGE ON SCHEMA public TO shockwave_runtime,shockwave_ocr;
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tableowner=current_user AND tablename<>'schema_migrations'
  LOOP EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO shockwave_runtime',t.tablename); END LOOP;
END $$;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO shockwave_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO shockwave_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO shockwave_runtime;
GRANT SELECT ON documents TO shockwave_ocr;
GRANT UPDATE(status,claimed_at,attempts,lease_token,extracted_data,raw_text,category,error,revision,scan_state) ON documents TO shockwave_ocr;
COMMIT;
