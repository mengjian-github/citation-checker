// Shared Stripe fulfillment for this site's verified payment paths:
// POST /api/pay/webhook (signature verified in backend/api.mjs),
// POST /api/pay/relay (verified by platform-owned handleShipsiteRelay, which
// calls fulfillStripeEvent through worker.mjs's `fulfill` option) and the
// server-side return check GET /api/pay/return.
//
// Nothing in here talks to Stripe. Every entry point receives an object that
// has already been verified by its caller, and every rule is checked against
// the site's own D1 order row (pay_orders) and this environment's project and
// mode before anything is granted:
//   - environment: preview/test vs production/live comes from the Worker var
//     SHIPSITE_ENVIRONMENT, never from which key happens to be configured
//   - project: metadata.shipsite_project_id must equal SHIPSITE_PROJECT_ID
//   - order: metadata.order_id must name a pay_orders row created before the
//     redirect, and its environment/project/tier/period/amount/currency must
//     all match the provider object
//   - buyer: client_reference_id/customer must match the saved order binding
//   - money: only payment_status === "paid" (or a settled async payment) can
//     grant; a completed but unpaid session stays pending
// Writes are atomic (one D1 batch) and idempotent (deterministic row ids and
// `WHERE status <> 'paid'` guards), keyed by order id and Stripe event id.

const PASS_DAYS = 30;

function jsonReceipt(extra = {}) {
  return { received: true, ...extra };
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function environmentMode(env) {
  return env?.SHIPSITE_ENVIRONMENT === "production" ? "live" : "test";
}

export function expectedLivemode(env) {
  return environmentMode(env) === "live";
}

async function tableExists(db, table) {
  const row = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").bind(table).first();
  return Boolean(row);
}

async function insertEventIfAbsent(db, eventKey, type, projectId) {
  if (!eventKey) return;
  if (!await tableExists(db, "shipsite_relay_events")) return;
  await db.prepare("INSERT OR IGNORE INTO shipsite_relay_events (event_id, event_type, project, processed_at_ms) VALUES (?, ?, ?, ?)")
    .bind(eventKey, String(type || "").slice(0, 120), String(projectId || ""), Date.now()).run();
}

async function eventSeen(db, eventKey) {
  if (!eventKey) return false;
  if (!await tableExists(db, "shipsite_relay_events")) return false;
  const seen = await db.prepare("SELECT event_id FROM shipsite_relay_events WHERE event_id = ?").bind(eventKey).first();
  return Boolean(seen);
}

function eventIdLooksLike(id) {
  return typeof id === "string" && id.length > 4 && id.length <= 200;
}

// The environment the provider object was created in must be this Worker's
// environment. A live-mode object never touches a preview/test deployment and
// a test-mode object never touches production.
export function modeMatchesObject(object, env) {
  const want = expectedLivemode(env);
  if (typeof object?.livemode === "boolean") return object.livemode === want;
  return want === false;
}

// True only when the metadata names THIS project exactly; missing or another
// project's id is never this site's event.
function isOurProject(metadata, env) {
  const projectId = String(env?.SHIPSITE_PROJECT_ID || "");
  if (!projectId) return false;
  return String(metadata?.shipsite_project_id || "") === projectId;
}

// Match a Checkout Session against the durable order row written before the
// redirect. Returns {ok:true, order, projectId} or {ok:false, reason}.
export async function orderForSession(env, session) {
  const db = env?.DB;
  const projectId = String(env?.SHIPSITE_PROJECT_ID || "");
  if (!db) return { ok: false, reason: "storage_unavailable" };
  if (!projectId) return { ok: false, reason: "project_unconfigured" };
  const meta = session?.metadata || {};
  if (String(meta.shipsite_project_id || "") !== projectId) return { ok: false, reason: "other_project" };
  const orderId = String(meta.order_id || "");
  if (!orderId) return { ok: false, reason: "missing_order" };
  const order = await db.prepare("SELECT * FROM pay_orders WHERE id = ?").bind(orderId).first();
  if (!order) return { ok: false, reason: "unknown_order" };
  if (String(order.project_id || "") !== projectId) return { ok: false, reason: "order_project_mismatch" };
  if (String(order.environment || "") !== environmentMode(env)) return { ok: false, reason: "order_environment_mismatch" };
  if (String(meta.shipsite_tier_id || "") !== String(order.tier || "")) return { ok: false, reason: "tier_mismatch" };
  if (typeof session.amount_total !== "number" || session.amount_total !== Number(order.amount_cents)) {
    return { ok: false, reason: "amount_mismatch" };
  }
  if (String(session.currency || "").toLowerCase() !== String(order.currency || "").toLowerCase()) {
    return { ok: false, reason: "currency_mismatch" };
  }
  const wantMode = order.mode === "payment" ? "payment" : "subscription";
  if (session.mode && String(session.mode) !== wantMode) return { ok: false, reason: "checkout_mode_mismatch" };
  const reference = session.client_reference_id ? String(session.client_reference_id) : "";
  if (reference && reference !== String(order.id) && reference !== String(order.user_id || "")) {
    return { ok: false, reason: "buyer_mismatch" };
  }
  if (order.stripe_customer && session.customer && String(session.customer) !== String(order.stripe_customer)) {
    return { ok: false, reason: "customer_mismatch" };
  }
  return { ok: true, order, projectId };
}

// Atomic, idempotent grant for one paid order. Shared by GET /api/pay/return
// and the signed webhook/relay event path.
export async function grantPaidOrder(env, order, session) {
  const db = env.DB;
  const now = new Date().toISOString();
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  const envMode = environmentMode(env);
  const fresh = await db.prepare("SELECT status FROM pay_orders WHERE id = ?").bind(order.id).first();
  if (fresh?.status === "paid") return { granted: false, duplicate: true };
  if (fresh?.status === "refunded") return { granted: false, refunded: true };
  const isSub = order.mode === "subscription";
  const sessionId = String(session?.id || order.stripe_session_id || "");
  const periodEnd = isSub ? null : new Date(Date.now() + PASS_DAYS * 86400000).toISOString();
  const subId = session?.subscription ? String(session.subscription) : null;
  const piId = session?.payment_intent ? String(session.payment_intent) : null;
  const customerId = session?.customer ? String(session.customer) : null;
  const buyerEmail = session?.customer_details?.email || session?.customer_email || order.buyer_email || null;
  const statements = [
    db.prepare(
      "UPDATE pay_orders SET status = 'paid', stripe_session_id = ?, stripe_payment_intent = COALESCE(?, stripe_payment_intent), stripe_subscription = COALESCE(?, stripe_subscription), stripe_customer = COALESCE(?, stripe_customer), buyer_email = COALESCE(?, buyer_email), updated_at = ? WHERE id = ? AND status <> 'paid'"
    ).bind(sessionId, piId, subId, customerId, buyerEmail, now, order.id),
    db.prepare(
      "INSERT OR IGNORE INTO pay_subscriptions (id, user_id, tier, status, current_period_end, stripe_session_id, project_id, environment, mode, period, amount_cents, currency, order_id, stripe_subscription_id, stripe_customer, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      `${order.id}:sub`, order.user_id ?? null, String(order.tier), periodEnd, sessionId, projectId, envMode,
      order.mode || null, order.period || null, Number(order.amount_cents), String(order.currency || "usd"),
      order.id, subId, customerId, now, now
    ),
  ];
  if (await tableExists(db, "shipsite_purchases")) {
    statements.push(db.prepare(
      "INSERT OR IGNORE INTO shipsite_purchases (id, project_id, session_id, order_id, subscription_id, buyer_user_id, buyer_email, tier_id, currency, amount_cents, mode, provider, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'stripe', 'active', ?, ?)"
    ).bind(
      `${order.id}:purchase`, projectId, sessionId, order.id, subId, order.user_id ?? null, buyerEmail,
      String(order.tier), String(order.currency || "usd"), Number(order.amount_cents), envMode, now, now
    ));
  }
  if (customerId && order.user_id) {
    statements.push(db.prepare(
      "UPDATE auth_users SET stripe_customer_id = ? WHERE id = ? AND (stripe_customer_id IS NULL OR stripe_customer_id = '')"
    ).bind(customerId, order.user_id));
  }
  await db.batch(statements);
  return { granted: true, duplicate: false };
}

async function findBySessionId(db, sessionId) {
  if (!sessionId) return null;
  return (await db.prepare("SELECT * FROM pay_orders WHERE stripe_session_id = ? LIMIT 1").bind(String(sessionId)).first()) ?? null;
}

/**
 * Apply one ALREADY VERIFIED Stripe event to this site's database.
 * Returns {received:true, ...} after every write committed; throws only when
 * fulfillment itself is unavailable so the caller lets the provider retry.
 */
export async function fulfillStripeEvent(event, env) {
  if (!env?.DB) throw new Error("stripe_fulfillment_unavailable");
  const db = env.DB;
  const body = event?.data?.object && typeof event.data.object === "object" ? event.data : event;
  const object = body?.object;
  const type = String(body?.type || event?.type || "");
  const eventKey = eventIdLooksLike(body?.id) ? body.id : (eventIdLooksLike(event?.id) ? event.id : null);
  if (!object || typeof object !== "object" || !type) throw new Error("stripe_event_invalid");
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  if (!projectId) throw new Error("stripe_project_unconfigured");
  const envMode = environmentMode(env);

  // --- checkout.session.completed / async_payment_succeeded ---------------
  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    if (!modeMatchesObject(object, env) || !modeMatchesObject({ livemode: body.livemode }, env)) {
      return jsonReceipt({ ignored: "environment_mismatch" });
    }
    if (await eventSeen(db, eventKey)) return jsonReceipt({ duplicate: true, reason: "event_id" });
    const meta = object.metadata || {};
    if (!isOurProject(meta, env)) return jsonReceipt({ ignored: "other_project" });
    const verdict = await orderForSession(env, object);
    if (!verdict.ok) return jsonReceipt({ ignored: verdict.reason });
    const order = verdict.order;
    // A completed session can be unpaid (async methods, delayed settlement):
    // only a settled payment can grant access.
    if (object.payment_status !== "paid") {
      return jsonReceipt({ ignored: "not_paid", order_id: String(order.id) });
    }
    const result = await grantPaidOrder(env, order, object);
    await insertEventIfAbsent(db, eventKey, type, projectId);
    return jsonReceipt({
      order_id: String(order.id),
      tier_id: String(order.tier),
      granted: result.granted,
      duplicate: result.duplicate || undefined,
    });
  }

  // --- customer.subscription.created / updated / deleted -------------------
  if (type === "customer.subscription.created" || type === "customer.subscription.updated" || type === "customer.subscription.deleted") {
    if (!modeMatchesObject(object, env) || !modeMatchesObject({ livemode: body.livemode }, env)) {
      return jsonReceipt({ ignored: "environment_mismatch" });
    }
    if (await eventSeen(db, eventKey)) return jsonReceipt({ duplicate: true, reason: "event_id" });
    if (object.metadata?.shipsite_project_id !== undefined && !isOurProject(object.metadata, env)) {
      return jsonReceipt({ ignored: "other_project" });
    }
    const subId = String(object.id || "");
    const row = await db.prepare(
      "SELECT id FROM pay_subscriptions WHERE stripe_subscription_id = ? AND project_id = ? AND environment = ? LIMIT 1"
    ).bind(subId, projectId, envMode).first();
    if (!row) return jsonReceipt({ ignored: "unknown_subscription" });
    const periodEnd = typeof object.current_period_end === "number"
      ? new Date(object.current_period_end * 1000).toISOString()
      : (typeof object.cancel_at === "number" ? new Date(object.cancel_at * 1000).toISOString() : null);
    const status = type.endsWith(".deleted") || object.status === "canceled" ? "canceled"
      : (object.status === "past_due" || object.status === "unpaid" ? "past_due" : "active");
    const now = new Date().toISOString();
    await db.batch([
      db.prepare("UPDATE pay_subscriptions SET status = ?, current_period_end = COALESCE(?, current_period_end), updated_at = ? WHERE id = ?")
        .bind(status, periodEnd, now, String(row.id)),
      db.prepare("UPDATE shipsite_purchases SET status = ?, updated_at = ? WHERE project_id = ? AND subscription_id = ? AND status <> 'refunded'")
        .bind(status === "active" ? "active" : status, now, projectId, subId),
    ]);
    await insertEventIfAbsent(db, eventKey, type, projectId);
    return jsonReceipt({ subscription_id: subId, status });
  }

  // --- invoice.paid (renewals only; the first purchase is granted at checkout)
  if (type === "invoice.paid") {
    if (!modeMatchesObject(object, env) || !modeMatchesObject({ livemode: body.livemode }, env)) {
      return jsonReceipt({ ignored: "environment_mismatch" });
    }
    if (await eventSeen(db, eventKey)) return jsonReceipt({ duplicate: true, reason: "event_id" });
    const meta = object.metadata || {};
    if (meta.shipsite_project_id !== undefined && !isOurProject(meta, env)) {
      return jsonReceipt({ ignored: "other_project" });
    }
    if (object.billing_reason && object.billing_reason !== "subscription_cycle") {
      return jsonReceipt({ ignored: "not_renewal" });
    }
    const subId = String(object.subscription || "");
    const row = await db.prepare(
      "SELECT id FROM pay_subscriptions WHERE stripe_subscription_id = ? AND project_id = ? AND environment = ? LIMIT 1"
    ).bind(subId, projectId, envMode).first();
    if (!row) return jsonReceipt({ ignored: "unknown_subscription" });
    const periodEnd = typeof object.period_end === "number" ? new Date(object.period_end * 1000).toISOString() : null;
    const now = new Date().toISOString();
    await db.batch([
      db.prepare("UPDATE pay_subscriptions SET status = 'active', current_period_end = COALESCE(?, current_period_end), updated_at = ? WHERE id = ?")
        .bind(periodEnd, now, String(row.id)),
      db.prepare("UPDATE shipsite_purchases SET status = 'active', updated_at = ? WHERE project_id = ? AND subscription_id = ? AND status <> 'refunded'")
        .bind(now, projectId, subId),
    ]);
    await insertEventIfAbsent(db, eventKey, type, projectId);
    return jsonReceipt({ subscription_id: subId, renewed: true });
  }

  // --- charge.refunded / refund.created / refund.updated -------------------
  if (type === "charge.refunded" || type === "refund.created" || type === "refund.updated") {
    if (!modeMatchesObject(object, env) || !modeMatchesObject({ livemode: body.livemode }, env)) {
      return jsonReceipt({ ignored: "environment_mismatch" });
    }
    if (await eventSeen(db, eventKey)) return jsonReceipt({ duplicate: true, reason: "event_id" });
    const refundId = type === "charge.refunded"
      ? (object.refunds?.data?.[0]?.id || null)
      : (object.id || null);
    const paymentIntent = type === "charge.refunded" ? String(object.payment_intent || "") : String(object.payment_intent || "");
    const metaOrder = object.metadata?.order_id ? String(object.metadata.order_id) : "";
    let order = null;
    if (metaOrder && object.metadata?.shipsite_project_id === projectId) {
      order = (await db.prepare("SELECT * FROM pay_orders WHERE id = ?").bind(metaOrder).first()) ?? null;
    }
    if (!order && paymentIntent) {
      order = (await db.prepare("SELECT * FROM pay_orders WHERE stripe_payment_intent = ? AND project_id = ? AND environment = ? LIMIT 1")
        .bind(paymentIntent, projectId, envMode).first()) ?? null;
    }
    if (!order) return jsonReceipt({ ignored: "unknown_charge" });
    if (String(order.project_id || "") !== projectId || String(order.environment || "") !== envMode) {
      return jsonReceipt({ ignored: "other_project" });
    }
    const refundedCents = type === "charge.refunded"
      ? Number(object.amount_refunded || 0)
      : (typeof object.amount === "number" ? Number(object.amount) : 0);
    const alreadyRefunded = await db.prepare("SELECT id FROM shipsite_purchases WHERE project_id = ? AND refund_id = ? LIMIT 1")
      .bind(projectId, refundId || "").first();
    if (refundId && alreadyRefunded) return jsonReceipt({ duplicate: true, reason: "refund_id" });
    const fullRefund = refundedCents >= Number(order.amount_cents || 0);
    const now = new Date().toISOString();
    const statements = [];
    if (fullRefund) {
      statements.push(db.prepare("UPDATE pay_orders SET status = 'refunded', updated_at = ? WHERE id = ?").bind(now, String(order.id)));
      statements.push(db.prepare("UPDATE pay_subscriptions SET status = 'refunded', updated_at = ? WHERE order_id = ?").bind(now, String(order.id)));
      statements.push(db.prepare(
        "UPDATE shipsite_purchases SET status = 'refunded', refund_id = COALESCE(?, refund_id), refunded_at = COALESCE(refunded_at, ?), updated_at = ? WHERE project_id = ? AND order_id = ?"
      ).bind(refundId, now, now, projectId, String(order.id)));
    } else {
      statements.push(db.prepare("UPDATE shipsite_purchases SET refund_id = COALESCE(refund_id, ?), updated_at = ? WHERE project_id = ? AND order_id = ?")
        .bind(refundId, now, projectId, String(order.id)));
    }
    await db.batch(statements);
    await insertEventIfAbsent(db, eventKey, type, projectId);
    return jsonReceipt({ refunded: true, order_id: String(order.id), amount_usd: Math.round(refundedCents) / 100, full: fullRefund });
  }

  // Unhandled notifications are acknowledged with zero side effects.
  return jsonReceipt({ ignored: "unhandled" });
}
