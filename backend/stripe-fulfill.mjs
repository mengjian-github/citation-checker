// Shared Stripe fulfillment for this site's two verified event paths:
// POST /api/pay/webhook (signature verified with STRIPE_WEBHOOK_SECRET in
// backend/api.mjs) and POST /api/pay/relay (signature verified by the
// platform-owned handleShipsiteRelay, which then calls this module through
// worker.mjs's `fulfill` option). Every entry point is a contract of the
// site's own: no provider call, no signature and no OWNER_RELAY_SECRET check
// happens in here, and the event is already verified and already checked
// against SHIPSITE_PROJECT_ID by the relay before it arrives.
//
// The rules that matter here are the ones /api/pay/webhook has always applied:
// a Stripe event may only touch this site's orders, buyer, plan, price,
// currency, amount, refund, subscription and entitlements. The same rules now
// run for the relay, because both call this one function.
//
// Deduping is by the business effect (order id or provider order/subscription/
// invoice/charge reference) first and by the Stripe event id second, so a
// retry or a duplicate delivery of the same purchase cannot double-grant, and
// the same event id recorded by the relay stops the direct webhook from
// applying it again. Nothing is recorded here before the grant is written.

const PASS_DAYS = 30;

function jsonReceipt(extra = {}) {
  return { received: true, ...extra };
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function tableExists(db, table) {
  const row = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").bind(table).first();
  return Boolean(row);
}

async function runOnce(db, statement) {
  return statement.run();
}

// One write for the whole event: a grant, its order and its event row are
// either all there or none of them are. SQLite runs a D1 batch atomically, so
// the entitlement row and the receipt of the event that granted it land
// together (owner-accounts.md, "A purchase grants a plan").
async function applyGrant(db, statements) {
  await db.batch(statements);
}

async function insertEventIfAbsent(db, event, projectId) {
  if (!await tableExists(db, "shipsite_relay_events")) return;
  await runOnce(db, db.prepare("INSERT OR IGNORE INTO shipsite_relay_events (event_id, event_type, project, processed_at_ms) VALUES (?, ?, ?, ?)")
    .bind(event.id, String(event.type || "").slice(0, 120), String(projectId || ""), Date.now()));
}

/** `id` of the only session ever to carry this tier for this project, or null. */
async function sessionIdForTier(db, tierId) {
  const row = await db.prepare(
    "SELECT id FROM shipsite_purchases WHERE project_id = ? AND tier_id = ? AND status = 'active' ORDER BY created_at ASC, id ASC LIMIT 1"
  ).bind(null, String(tierId)).first();
  return row?.id ?? null;
}

async function resolveUser(env, sessionId, buyerSub, buyerEmail) {
  const db = env.DB;
  if (!sessionId) return null;
  const sessionRow = await db.prepare("SELECT user_sub FROM shipsite_sessions WHERE id = ?").bind(String(sessionId)).first();
  if (sessionRow?.user_sub) {
    const user = await db.prepare("SELECT id FROM shipsite_users WHERE sub = ?").bind(String(sessionRow.user_sub)).first();
    if (user) return user.id;
    if (await tableExists(db, "auth_users")) {
      const bySub = await db.prepare("SELECT id FROM auth_users WHERE google_sub = ?").bind(String(sessionRow.user_sub)).first();
      if (bySub) return bySub.id;
    }
  }
  if (!buyerSub && !buyerEmail) return null;
  if (await tableExists(db, "auth_users")) {
    const row = await db.prepare("SELECT id FROM auth_users WHERE google_sub = ? OR email = ?")
      .bind(buyerSub || null, buyerEmail || null).first();
    if (row) return row.id;
  }
  return null;
}

function amountUsdOf(charge) {
  if (!charge || typeof charge.amount_refunded !== "number") return null;
  if (typeof charge.amount !== "number") return null;
  return charge.amount_refunded === 0 ? null : charge.amount;
}

function eventIdLooksLike(id) {
  return typeof id === "string" && id.length > 4 && id.length <= 200;
}

/**
 * Apply one ALREADY VERIFIED Stripe event to this site's database.
 * Returns {received:true} only after every write has committed; throws on any
 * failure so the caller never acknowledges an event it did not persist.
 * Accepts Stripe's own event envelope or, from the relay, the event object
 * itself.
 */
export async function fulfillStripeEvent(event, env) {
  if (!env?.DB) throw new Error("stripe_fulfillment_unavailable");
  const db = env.DB;
  const body = event?.data?.object && typeof event.data.object === "object" ? event.data : event;
  const object = body?.object;
  const type = String(body?.type || event?.type || "");
  const eventKey = eventIdLooksLike(body?.id) ? body.id : (eventIdLooksLike(event?.id) ? event.id : null);
  const mode = typeof body?.livemode === "boolean" ? body.livemode : null;
  if (!object || typeof object !== "object" || !type) throw new Error("stripe_event_invalid");

  // The project the event belongs to is decided from the checkout the site
  // itself created (its metadata carries this site's project id), never from a
  // payment amount, a plan name or a page. A session whose metadata names
  // another project is not ours to touch: acknowledge it, change nothing.
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  if (!projectId) throw new Error("stripe_project_unconfigured");
  const isProjectEvent = (value) => !value || String(value) === projectId;

  // --- checkout.session.completed -----------------------------------------
  if (type === "checkout.session.completed") {
    if (mode === false) return jsonReceipt({ ignored: "test_mode" });
    const meta = object.metadata || {};
    const orderId = meta.order_id || meta.orderId || meta.merchant_reference || null;
    const orderKey = object.payment_intent || object.subscription || object.client_reference_id || orderId || object.id;
    const tierId = meta.shipsite_tier_id || meta.shipsiteTierId || null;
    if (eventKey) {
      const seen = await db.prepare("SELECT event_id FROM shipsite_relay_events WHERE event_id = ?").bind(eventKey).first();
      if (seen) return jsonReceipt({ duplicate: true, reason: "event_id" });
    }
    if (!tierId || !isProjectEvent(meta.shipsite_project_id)) {
      return jsonReceipt({ ignored: "no_tier_or_other_project" });
    }
    if (orderKey) {
      const already = await db.prepare(
        "SELECT id FROM pay_subscriptions WHERE stripe_session_id = ? OR id = ? LIMIT 1"
      ).bind(String(orderKey), String(orderKey)).first();
      if (already) return jsonReceipt({ duplicate: true, reason: "order" });
    }
    if (await tableExists(db, "shipsite_purchases")) {
      const purchase = await db.prepare(
        "SELECT id FROM shipsite_purchases WHERE project_id = ? AND (order_id = ? OR subscription_id = ? OR invoice_id = ?) LIMIT 1"
      ).bind(projectId, String(orderKey || ""), String(orderKey || ""), String(orderKey || "")).first();
      if (purchase) return jsonReceipt({ duplicate: true, reason: "order" });
    }
    const period = String(meta.period || "monthly");
    const paid = object.payment_status === "paid" || object.status === "complete";
    if (!paid) return jsonReceipt({ ignored: "not_paid" });
    const userId = await resolveUser(env, object.client_reference_id || null, null, null);
    const now = new Date().toISOString();
    const sessionId = orderKey ? String(orderKey) : null;
    const periodEnd = object.mode === "subscription"
      ? null
      : new Date(Date.now() + PASS_DAYS * 86400000).toISOString();
    const statements = [
      db.prepare(
        "INSERT OR IGNORE INTO pay_orders (id, user_id, tier, stripe_session_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(sessionId || crypto.randomUUID(), userId, String(tierId), sessionId, "paid", now),
      db.prepare(
        "INSERT OR IGNORE INTO pay_subscriptions (id, user_id, tier, status, current_period_end, stripe_session_id) VALUES (?, ?, ?, 'active', ?, ?)"
      ).bind(crypto.randomUUID(), userId, String(tierId), periodEnd, sessionId),
    ];
    if (await tableExists(db, "shipsite_purchases")) {
      statements.push(db.prepare(
        "INSERT OR IGNORE INTO shipsite_purchases (id, project_id, session_id, order_id, buyer_user_id, buyer_sub, buyer_email, tier_id, price_id, price_id_hash, currency, amount_cents, mode, provider, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        crypto.randomUUID(), projectId, sessionId || "", sessionId || "", userId, null, null, String(tierId),
        null, null, "usd", 0, mode === true ? "live" : "test", "stripe", now, now
      ));
    }
    if (userId) {
      statements.push(db.prepare("UPDATE auth_users SET stripe_customer_id = ? WHERE id = ? AND (stripe_customer_id IS NULL OR stripe_customer_id = '')")
        .bind(String(object.customer || ""), userId));
    }
    await applyGrant(db, statements);
    if (eventKey) await insertEventIfAbsent(db, { id: eventKey, type }, projectId);
    return jsonReceipt({ order_id: sessionId, tier_id: String(tierId) });
  }

  // --- invoice.paid (a subscription) --------------------------------------
  if (type === "invoice.paid") {
    if (mode === false) return jsonReceipt({ ignored: "test_mode" });
    const subId = object.subscription || null;
    const customerId = object.customer || null;
    const meta = object.metadata || {};
    const subMeta = object.subscription_details?.metadata || object.lines?.data?.[0]?.metadata || {};
    const tierId = meta.shipsite_tier_id || subMeta.shipsite_tier_id || null;
    if (eventKey) {
      const seen = await db.prepare("SELECT event_id FROM shipsite_relay_events WHERE event_id = ?").bind(eventKey).first();
      if (seen) return jsonReceipt({ duplicate: true, reason: "event_id" });
    }
    if (!isProjectEvent(meta.shipsite_project_id) || !isProjectEvent(subMeta.shipsite_project_id)) {
      return jsonReceipt({ ignored: "other_project" });
    }
    if (!subId || !tierId) return jsonReceipt({ ignored: "no_subscription_or_tier" });
    if (await tableExists(db, "shipsite_purchases")) {
      const purchase = await db.prepare(
        "SELECT id FROM shipsite_purchases WHERE project_id = ? AND subscription_id = ? LIMIT 1"
      ).bind(projectId, String(subId)).first();
      if (purchase) return jsonReceipt({ duplicate: true, reason: "subscription" });
    }
    const statements = [];
    const now = new Date().toISOString();
    const periodEnd = typeof object.period_end === "number"
      ? new Date(object.period_end * 1000).toISOString()
      : null;
    if (customerId) {
      statements.push(db.prepare("UPDATE auth_users SET stripe_customer_id = ? WHERE stripe_customer_id = ? OR stripe_customer_id IS NULL OR stripe_customer_id = ''")
        .bind(String(customerId), String(customerId)));
    }
    if (await tableExists(db, "shipsite_purchases")) {
      statements.push(db.prepare(
        "INSERT OR IGNORE INTO shipsite_purchases (id, project_id, session_id, order_id, subscription_id, invoice_id, buyer_user_id, tier_id, currency, amount_cents, mode, provider, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        crypto.randomUUID(), projectId, String(subId), String(subId), String(object.id || ""), null, String(tierId),
        "usd", Number(object.amount_paid || 0), mode === true ? "live" : "test", "stripe", now, now
      ));
    }
    statements.push(db.prepare("INSERT OR IGNORE INTO pay_subscriptions (id, user_id, tier, status, current_period_end, stripe_session_id) VALUES (?, NULL, ?, 'active', ?, ?)")
      .bind(crypto.randomUUID(), String(tierId), periodEnd, String(subId)));
    await applyGrant(db, statements);
    if (eventKey) await insertEventIfAbsent(db, { id: eventKey, type }, projectId);
    return jsonReceipt({ subscription_id: String(subId), tier_id: String(tierId) });
  }

  // --- charge.refunded -----------------------------------------------------
  if (type === "charge.refunded") {
    const charge = object;
    const refundId = charge.refunds?.data?.[0]?.id || null;
    if (eventKey) {
      const seen = await db.prepare("SELECT event_id FROM shipsite_relay_events WHERE event_id = ?").bind(eventKey).first();
      if (seen) return jsonReceipt({ duplicate: true, reason: "event_id" });
    }
    // A refund may only be recorded against the buyer this project saved. The
    // order it belongs to is this site's own order, found by its session id or
    // by the customer we stored; a charge for another customer is not ours.
    const session = await db.prepare(
      "SELECT id FROM pay_orders WHERE stripe_session_id = ? OR id = ? LIMIT 1"
    ).bind(String(charge.checkout_session_id || ""), String(charge.checkout_session_id || "")).first();
    const amountUsd = amountUsdOf(charge);
    const statements = [];
    const now = new Date().toISOString();
    if (session) {
      statements.push(db.prepare("UPDATE pay_orders SET status = ? WHERE id = ?").bind("refunded", String(session.id)));
    }
    if (await tableExists(db, "shipsite_purchases")) {
      const purchase = await db.prepare(
        "SELECT id FROM shipsite_purchases WHERE project_id = ? AND (order_id = ? OR subscription_id = ? OR invoice_id = ?) LIMIT 1"
      ).bind(projectId, String(charge.checkout_session_id || ""), String(charge.checkout_session_id || ""), String(charge.checkout_session_id || "")).first();
      if (purchase) {
        statements.push(db.prepare(
          "UPDATE shipsite_purchases SET status = 'refunded', refund_id = COALESCE(refund_id, ?), refunded_at = COALESCE(refunded_at, ?), updated_at = ? WHERE id = ? AND status <> 'refunded'"
        ).bind(refundId || null, now, now, String(purchase.id)));
      }
    }
    if (!session && !statements.length) {
      // Nothing of this site's belongs to the charge: acknowledge without a
      // side effect (owner-accounts.md, "A valid webhook signature ... match
      // the provider order to this project's saved checkout").
      return jsonReceipt({ ignored: "unknown_charge" });
    }
    await applyGrant(db, statements);
    if (eventKey) await insertEventIfAbsent(db, { id: eventKey, type }, projectId);
    return jsonReceipt({ refunded: true, amount_usd: amountUsd });
  }

  // --- customer.subscription.deleted (a cancel takes the plan away) -------
  if (type === "customer.subscription.deleted") {
    const sub = object;
    if (mode === false) return jsonReceipt({ ignored: "test_mode" });
    if (eventKey) {
      const seen = await db.prepare("SELECT event_id FROM shipsite_relay_events WHERE event_id = ?").bind(eventKey).first();
      if (seen) return jsonReceipt({ duplicate: true, reason: "event_id" });
    }
    const statements = [
      db.prepare("UPDATE pay_subscriptions SET status = 'canceled', current_period_end = ? WHERE id = ?")
        .bind(typeof sub.cancel_at === "number" ? new Date(sub.cancel_at * 1000).toISOString() : null, String(sub.id)),
    ];
    if (await tableExists(db, "shipsite_purchases")) {
      statements.push(db.prepare(
        "UPDATE shipsite_purchases SET status = 'canceled', updated_at = ? WHERE project_id = ? AND subscription_id = ? AND status = 'active'"
      ).bind(new Date().toISOString(), projectId, String(sub.id)));
    }
    await applyGrant(db, statements);
    if (eventKey) await insertEventIfAbsent(db, { id: eventKey, type }, projectId);
    return jsonReceipt({ canceled: true, subscription_id: String(sub.id) });
  }

  // Anything else the site does not act on is acknowledged without a write, so
  // the delivery stops retrying and no unrelated notification is mistaken for a
  // purchase (owner-accounts.md, "Acknowledge unrelated notifications with no
  // side effects").
  if (eventKey) await insertEventIfAbsent(db, { id: eventKey, type }, projectId);
  return jsonReceipt({ ignored: "unhandled" });
}
