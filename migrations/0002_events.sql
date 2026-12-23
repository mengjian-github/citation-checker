-- Site events (the client kit's task_start / task_complete / task_error, cta_click,
-- page_view). Aggregate rows (no session id) carry no identifiers at all.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT,
  path TEXT,
  sid TEXT,
  props TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_name_time ON shipsite_events (name, created_at);
