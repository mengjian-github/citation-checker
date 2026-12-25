-- Shared Stripe fulfillment (backend/stripe-fulfill.mjs) for the two verified
-- event paths: POST /api/pay/webhook and POST /api/pay/relay via the platform's
-- handleShipsiteRelay. Every row this file creates is written only after the
-- event has been verified and matched to this project; the event id row is the
-- cross-route dedupe.

CREATE TABLE IF NOT EXISTS shipsite_relay_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT,
  project TEXT,
  processed_at_ms INTEGER
);
