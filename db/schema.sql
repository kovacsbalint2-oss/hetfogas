-- A Hétfogás önálló webalkalmazás adatbázissémája (PostgreSQL).
-- Egyszer kell lefuttatni az új adatbázison. Az azonosítókat az alkalmazás generálja.

CREATE TABLE IF NOT EXISTS households (
  id UUID PRIMARY KEY,
  invite_code TEXT NOT NULL UNIQUE,
  state_json TEXT,
  state_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  household_id UUID NOT NULL REFERENCES households (id),
  privacy_accepted_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS users_household_idx ON users (household_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

-- Számlálók a korlátozásokhoz (belépési kísérletek, napi generálási keret). A lejárt sorok törölhetők.
CREATE TABLE IF NOT EXISTS usage_counters (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS usage_counters_expires_idx ON usage_counters (expires_at);
