CREATE TABLE IF NOT EXISTS access_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  menus text[] NOT NULL,
  can_edit boolean NOT NULL DEFAULT false,
  can_approve boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS access_groups_name_unique ON access_groups(lower(name));
INSERT INTO access_groups(name,menus,can_edit,can_approve) VALUES
  ('Staff PMO',ARRAY['projects','operations','meetings','assignments','risks','mom','bast','documents','changes','closure','actions','approvals','assistant'],true,false),
  ('Manajer PMO',ARRAY['projects','operations','meetings','assignments','risks','mom','bast','documents','finance','changes','closure','actions','approvals','portfolio','assistant'],true,true)
ON CONFLICT DO NOTHING;
ALTER TABLE users ADD COLUMN IF NOT EXISTS access_group_id uuid REFERENCES access_groups(id) ON DELETE RESTRICT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_subject text UNIQUE;

CREATE TABLE IF NOT EXISTS auth_flows (
  token_hash text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('google', 'passkey_register', 'passkey_login')),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  data jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_flows_expires ON auth_flows(expires_at);
CREATE TABLE IF NOT EXISTS passkeys (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL CHECK (counter >= 0),
  transports text[] NOT NULL DEFAULT '{}',
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys(user_id);

ALTER TABLE project_modules DROP CONSTRAINT IF EXISTS project_modules_kind_check;
ALTER TABLE project_modules ADD CONSTRAINT project_modules_kind_check
  CHECK (kind IN ('operations', 'risks', 'assignments', 'mom', 'bast'));

CREATE TABLE IF NOT EXISTS simpro_project_links (
  source_code text PRIMARY KEY,
  project_id uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE
);
