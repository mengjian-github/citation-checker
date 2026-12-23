-- Citation Checker: sessions, orders, subscriptions, contact messages.
CREATE TABLE IF NOT EXISTS auth_users (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE,
  email TEXT,
  stripe_customer_id TEXT,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT,
  expires_at TEXT
);
CREATE TABLE IF NOT EXISTS pay_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  tier TEXT,
  stripe_session_id TEXT,
  status TEXT,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS pay_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  tier TEXT,
  status TEXT,
  current_period_end TEXT,
  stripe_session_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  email TEXT,
  message TEXT,
  ip TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON auth_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_subs_user ON pay_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS idx_contact_ip_time ON shipsite_contact_messages (ip, created_at);
