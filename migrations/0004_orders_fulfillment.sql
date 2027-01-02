-- Durable checkout orders and shared idempotent Stripe fulfillment.
-- pay_orders is written BEFORE redirect to the provider (opaque order id),
-- bound to the signed-in buyer or the guest device token, the environment
-- (preview/test vs production/live), the project, tier, period, approved
-- amount and currency. Return, webhook and relay all verify the provider
-- object against this row before granting anything.

ALTER TABLE pay_orders ADD COLUMN project_id TEXT;
ALTER TABLE pay_orders ADD COLUMN environment TEXT;
ALTER TABLE pay_orders ADD COLUMN mode TEXT;
ALTER TABLE pay_orders ADD COLUMN period TEXT;
ALTER TABLE pay_orders ADD COLUMN amount_cents INTEGER;
ALTER TABLE pay_orders ADD COLUMN currency TEXT;
ALTER TABLE pay_orders ADD COLUMN guest_token TEXT;
ALTER TABLE pay_orders ADD COLUMN buyer_email TEXT;
ALTER TABLE pay_orders ADD COLUMN stripe_payment_intent TEXT;
ALTER TABLE pay_orders ADD COLUMN stripe_subscription TEXT;
ALTER TABLE pay_orders ADD COLUMN stripe_customer TEXT;
ALTER TABLE pay_orders ADD COLUMN updated_at TEXT;

CREATE INDEX IF NOT EXISTS idx_pay_orders_session ON pay_orders (stripe_session_id);
CREATE INDEX IF NOT EXISTS idx_pay_orders_pi ON pay_orders (stripe_payment_intent);
CREATE INDEX IF NOT EXISTS idx_pay_orders_sub ON pay_orders (stripe_subscription);

ALTER TABLE pay_subscriptions ADD COLUMN project_id TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN environment TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN mode TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN period TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN amount_cents INTEGER;
ALTER TABLE pay_subscriptions ADD COLUMN currency TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN order_id TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN stripe_subscription_id TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN stripe_customer TEXT;
ALTER TABLE pay_subscriptions ADD COLUMN updated_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subs_stripe_sub ON pay_subscriptions (stripe_subscription_id);

CREATE TABLE IF NOT EXISTS shipsite_purchases (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  session_id TEXT,
  order_id TEXT,
  subscription_id TEXT,
  invoice_id TEXT,
  buyer_user_id TEXT,
  buyer_sub TEXT,
  buyer_email TEXT,
  tier_id TEXT,
  price_id TEXT,
  price_id_hash TEXT,
  currency TEXT,
  amount_cents INTEGER,
  mode TEXT,
  provider TEXT,
  status TEXT,
  refund_id TEXT,
  refunded_at TEXT,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_purchases_order ON shipsite_purchases (project_id, order_id);
CREATE INDEX IF NOT EXISTS idx_purchases_sub ON shipsite_purchases (project_id, subscription_id);
CREATE INDEX IF NOT EXISTS idx_purchases_refund ON shipsite_purchases (refund_id);
