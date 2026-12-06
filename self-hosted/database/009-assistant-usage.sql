CREATE TABLE IF NOT EXISTS assistant_daily_usage (
  day date NOT NULL, scope text NOT NULL,
  requests bigint NOT NULL DEFAULT 0 CHECK(requests>=0),
  tokens bigint NOT NULL DEFAULT 0 CHECK(tokens>=0),
  PRIMARY KEY(day,scope)
);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS mfa_verified boolean NOT NULL DEFAULT false;
