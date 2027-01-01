// Citation Checker's own backend: Google sign-in, Stripe subscriptions, the
// contact form and the tier limits. Everything lives in the owner's D1 (DB).
// Nothing about a check is ever uploaded: these routes only carry sessions,
// orders and contact messages.

const TIER_LIMITS = {
  free: { monthly_checks: 30, refs_per_check: 30 },
  pro: { monthly_checks: 200, refs_per_check: 500 },
  lab: { monthly_checks: 600, refs_per_check: 2000 },
  passport: { monthly_checks: null, refs_per_check: 2000, days: 30 },
};

// Approved pricing contract (.shipsite/plan/offline-checkout.json):
// plan keys, billing period and amount in cents.
const PLANS = {
  pro: { tier: "pro", period: "month", amount: 999, name: "Citation Checker Pro — monthly" },
  "pro-annual": { tier: "pro-annual", period: "year", amount: 9900, name: "Citation Checker Pro — annual" },
  lab: { tier: "lab", period: "month", amount: 1999, name: "Citation Checker Lab — monthly" },
  "lab-annual": { tier: "lab-annual", period: "year", amount: 19900, name: "Citation Checker Lab — annual" },
  "pass-30": { tier: "pass-30", period: "one_off", amount: 1499, name: "Citation Checker 30-day pass" },
};

// Approved first-month intro offer shown on the pricing page: Pro monthly is
// $4.99 for the first month (new customers only), then $9.99 a month.
const INTRO_OFFERS = {
  pro: { first_amount_cents: 499, amount_off_cents: 500 },
};

const PERIOD_ALIASES = {
  month: "month", monthly: "month",
  year: "year", annual: "year", yearly: "year",
  one_off: "one_off", once: "one_off", none: "one_off",
};

const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";
const GUEST_COOKIE = "cc_checkout_guest";
const SESSION_DAYS = 30;
const CRAWLER_UA = /bot\b|bot\/|crawl|spider|slurp|googlebot|bingbot|yandex|duckduckbot|baiduspider|facebookexternalhit|embedly|preview|headless|lighthouse/i;

function isCrawler(request) {
  const ua = request.headers.get("User-Agent") ?? "";
  return !ua || CRAWLER_UA.test(ua);
}

// A session the platform's auth module (lib/shipsite-auth.mjs) wrote into the
// shared `shipsite_sessions` table: (id, token_hash, user_sub, user_email,
// expires_at). `handleShipsiteAuth` mounts above this handler and returns
// null when its broker pair is not bound, so this path only runs for a
// session row that already exists — no Google client is used here.
async function readShipsiteSessionUser(env, request) {
  if (!env.DB) return null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    "SELECT id, user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?"
  ).bind(tokenHash, now).first();
  return row ?? null;
}

import { fulfillStripeEvent, environmentMode, modeMatchesObject, orderForSession, grantPaidOrder } from "./stripe-fulfill.mjs";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function isBrowserNavigation(request) {
  const mode = request.headers.get("Sec-Fetch-Mode");
  const accept = request.headers.get("Accept") ?? "";
  return mode === "navigate" || (!mode && accept.includes("text/html"));
}

// A /api address a visitor opens in the address bar answers a page in the
// site's voice, never raw JSON or an error dump.
function humanPage(title, lines) {
  const body = lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n      ");
  return new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} – Citation Checker</title>
<style>body{font:16px/1.6 system-ui,sans-serif;margin:0;color:#1c2333;background:#f6f7fb}
main{max-width:34rem;margin:14vh auto 4rem;padding:0 1.25rem}
h1{font-size:1.5rem}a{color:#1f5eff}</style>
<main><h1>${escapeHtml(title)}</h1>
      ${body}
      <p><a href="/">Back to Citation Checker</a></p></main>
</html>`, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function cookieValue(request, name) {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

async function sessionUser(env, request) {
  const row = await sessionRow(env, request);
  if (!row) return null;
  const user = await ownerUser(env, row.user_sub);
  return {
    id: row.id,
    email: row.user_email ?? "",
    google_sub: row.user_sub ?? "",
    stripe_customer_id: user?.stripe_customer_id ?? "",
  };
}

// The row the Shipsite auth module writes: id, token_hash (SHA-256 hex of the
// shipsite_session token), user_sub, user_email, expires_at (ISO).
async function sessionRow(env, request) {
  if (!env.DB) return null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    "SELECT id, user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?"
  ).bind(tokenHash, now).first();
  return row ?? null;
}

// The site's own account record, keyed by the Google subject the broker mapped
// the session to. Optional: sessions work without it.
async function ownerUser(env, sub) {
  if (!env.DB || !sub) return null;
  const row = await env.DB.prepare(
    "SELECT id, email, name, picture, stripe_customer_id FROM auth_users WHERE google_sub = ?"
  ).bind(sub).first();
  return row ?? null;
}

// The plan the buyer actually paid for, if their subscription is still live.
async function activePlanTier(env, sub) {
  if (!env.DB || !sub) return null;
  const row = await env.DB.prepare(
    "SELECT s.tier FROM pay_subscriptions s JOIN auth_users u ON u.id = s.user_id WHERE u.google_sub = ? AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1"
  ).bind(sub).first();
  return row?.tier ?? null;
}

function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function clearSessionCookies() {
  return [
    `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    `${HINT_COOKIE}=; Path=/; Secure; SameSite=Lax; Max-Age=0`,
  ];
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function paymentKey(env) {
  // Mode comes from the Worker environment, never from which key happens to exist.
  return environmentMode(env) === "live"
    ? (env?.PAYMENT_SECRET_KEY || "")
    : (env?.PAYMENT_TEST_SECRET_KEY || "");
}

async function stripeCall(env, path, params) {
  const key = paymentKey(env);
  if (!key) return { notConnected: true };
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === undefined || v === null) continue;
    body.append(k, String(v));
  }
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? body.toString() : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// ---- Google sign-in ----------------------------------------------------------

function googleConfigured(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

async function handleGoogleStart(request, env) {
  const origin = new URL(request.url).origin;
  if (!googleConfigured(env)) {
    const url = `${origin}/?sign_in=google_auth_not_configured`;
    if (isBrowserNavigation(request)) return Response.redirect(url, 302);
    return json({ error: "google_auth_not_configured" }, 409);
  }
  const state = await randomToken(16);
  const redirectUri = `${origin}/api/auth/google/callback`;
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  auth.searchParams.set("redirect_uri", redirectUri);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "openid email profile");
  auth.searchParams.set("state", state);
  auth.searchParams.set("prompt", "select_account");
  return Response.redirect(auth.toString(), 302);
}

function decodeIdToken(idToken) {
  try {
    const payload = idToken.split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
}

async function handleGoogleCallback(request, env) {
  const origin = new URL(request.url).origin;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (!code || !googleConfigured(env)) return Response.redirect(`${origin}/?sign_in=google_error`, 302);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }).toString(),
  });
  const token = await tokenRes.json().catch(() => ({}));
  const claims = token.id_token ? decodeIdToken(token.id_token) : null;
  if (!claims?.sub) return Response.redirect(`${origin}/?sign_in=google_error`, 302);

  const now = new Date().toISOString();
  let user = await env.DB.prepare("SELECT id FROM auth_users WHERE google_sub = ?").bind(claims.sub).first();
  if (!user) {
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO auth_users (id, google_sub, email, created_at) VALUES (?, ?, ?, ?)")
      .bind(id, claims.sub, claims.email ?? null, now).run();
    user = { id };
  } else {
    await env.DB.prepare("UPDATE auth_users SET email = ? WHERE id = ?").bind(claims.email ?? null, user.id).run();
  }
  const session = await randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.DB.prepare("INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(session, user.id, expires).run();
  return new Response(null, {
    status: 302,
    headers: { Location: `${origin}/?signed_in=1`, "Set-Cookie": sessionCookie(session, SESSION_DAYS * 86400) },
  });
}

// ---- Payments ----------------------------------------------------------------

async function handleCheckout(request, env) {
  const origin = new URL(request.url).origin;
  if (isCrawler(request)) return json({ error: "crawler_forbidden" }, 403);
  if (env.SALES_PAUSED === "1") return json({ error: "sales_paused" }, 503);
  if (!paymentKey(env)) return json({ error: "payment_not_connected" }, 503);
  if (!env.DB) return json({ error: "storage_unavailable" }, 503);
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  if (!projectId) return json({ error: "project_unconfigured" }, 503);

  const url = new URL(request.url);
  const planKey = String(url.searchParams.get("plan") || url.searchParams.get("tier") || "").trim();
  const plan = PLANS[planKey];
  if (!plan) return json({ error: "unknown_plan" }, 400);
  const requestedInterval = (url.searchParams.get("interval") || url.searchParams.get("period") || "").trim().toLowerCase();
  if (requestedInterval) {
    const mapped = PERIOD_ALIASES[requestedInterval];
    if (!mapped || mapped !== plan.period) return json({ error: "wrong_interval" }, 400);
    if (!plan.amount) return json({ error: "missing_price" }, 400);
  }
  if (!plan.amount || plan.amount <= 0) return json({ error: "missing_price" }, 400);

  const envMode = environmentMode(env);
  const orderMode = plan.period === "one_off" ? "payment" : "subscription";
  const buyer = await readShipsiteSessionUser(env, request);
  const buyerId = buyer ? String(buyer.id ?? buyer.user_sub ?? "") || null : null;
  let guestToken = cookieValue(request, GUEST_COOKIE);
  let setGuest = false;
  if (!buyerId && !guestToken) {
    guestToken = crypto.randomUUID();
    setGuest = true;
  }

  // First-month intro (Pro monthly): new customers only. Applied at checkout as
  // a single-period coupon through a first-time promotion code; a returning
  // buyer (any prior paid order or live subscription on this project) pays the
  // full price.
  const intro = INTRO_OFFERS[plan.tier];
  let introPromoId = null;
  let orderAmount = plan.amount;
  if (intro && plan.period === "month" && orderMode === "subscription") {
    let firstTime = true;
    if (buyerId) {
      const prior = await env.DB.prepare(
        "SELECT id FROM pay_orders WHERE user_id = ? AND project_id = ? AND status NOT IN ('pending','failed','canceled','cancelled','refunded') LIMIT 1"
      ).bind(buyerId, projectId).first().catch(() => null);
      const priorSub = await env.DB.prepare(
        "SELECT id FROM pay_subscriptions WHERE user_id = ? AND project_id = ? AND status = 'active' LIMIT 1"
      ).bind(buyerId, projectId).first().catch(() => null);
      firstTime = !prior && !priorSub;
    }
    if (firstTime) {
      const scope = (await sha256Hex(projectId)).slice(0, 10);
      const couponId = ("cc_pro_intro_" + scope).slice(0, 50);
      let couponReady = false;
      const existing = await stripeCall(env, "coupons/" + encodeURIComponent(couponId));
      if (existing?.ok && existing.data?.id) {
        couponReady = true;
      } else if (existing && !existing.notConnected) {
        const created = await stripeCall(env, "coupons", {
          id: couponId,
          amount_off: String(intro.amount_off_cents),
          currency: "usd",
          duration: "once",
          name: "Citation Checker Pro — $4.99 first month",
          "metadata[shipsite_project_id]": projectId,
          "metadata[shipsite_tier_id]": "pro",
        });
        couponReady = Boolean(created?.ok && created.data?.id);
        if (!couponReady) logSafe("intro_coupon_failed", created?.status);
      }
      if (couponReady) {
        const code = ("CCPROINTRO-" + scope).toUpperCase();
        let promoId = null;
        const found = await stripeCall(env, "promotion_codes?code=" + encodeURIComponent(code) + "&limit=1");
        if (found?.ok && Array.isArray(found.data?.data) && found.data.data[0]?.id) {
          promoId = String(found.data.data[0].id);
        } else {
          const made = await stripeCall(env, "promotion_codes", {
            coupon: couponId,
            code,
            "restrictions[first_time_transaction]": "true",
            "metadata[shipsite_project_id]": projectId,
            "metadata[shipsite_tier_id]": "pro",
          });
          if (made?.ok && made.data?.id) promoId = String(made.data.id);
          else logSafe("intro_promo_failed", made?.status);
        }
        if (promoId) {
          introPromoId = promoId;
          orderAmount = intro.first_amount_cents;
        }
      }
    }
  }

  const orderId = "ord_" + crypto.randomUUID().replace(/-/g, "");
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO pay_orders (id, user_id, tier, status, created_at, project_id, environment, mode, period, amount_cents, currency, guest_token, updated_at) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, 'usd', ?, ?)"
  ).bind(orderId, buyerId, plan.tier, now, projectId, envMode, orderMode, plan.period, orderAmount, guestToken ?? null, now).run();

  const meta = {
    "metadata[shipsite_project_id]": projectId,
    "metadata[order_id]": orderId,
    "metadata[shipsite_tier_id]": plan.tier,
  };
  const params = {
    mode: orderMode,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(plan.amount),
    "line_items[0][price_data][product_data][name]": plan.name,
    client_reference_id: orderId,
    success_url: origin + "/api/pay/return?session_id={CHECKOUT_SESSION_ID}",
    cancel_url: origin + "/?checkout=cancel",
    ...meta,
  };
  if (orderMode === "subscription") {
    params["line_items[0][price_data][recurring][interval]"] = plan.period === "year" ? "year" : "month";
    params["subscription_data[metadata][shipsite_project_id]"] = projectId;
    params["subscription_data[metadata][order_id]"] = orderId;
    params["subscription_data[metadata][shipsite_tier_id]"] = plan.tier;
  } else {
    params["payment_intent_data[metadata][shipsite_project_id]"] = projectId;
    params["payment_intent_data[metadata][order_id]"] = orderId;
    params["payment_intent_data[metadata][shipsite_tier_id]"] = plan.tier;
  }
  if (buyerId) {
    const row = await env.DB.prepare("SELECT stripe_customer_id FROM auth_users WHERE id = ?").bind(buyerId).first().catch(() => null);
    if (row?.stripe_customer_id) params.customer = row.stripe_customer_id;
  }
  if (introPromoId) {
    params["discounts[0][promotion_code]"] = introPromoId;
    params["metadata[intro_offer]"] = "pro_first_month_499";
  }

  let session;
  try {
    session = await stripeCall(env, "checkout/sessions", params);
  } catch (err) {
    await env.DB.prepare("UPDATE pay_orders SET status = 'failed', updated_at = ? WHERE id = ?").bind(new Date().toISOString(), orderId).run().catch(() => {});
    return json({ error: "payment_provider_error" }, 502);
  }
  if (!session || !session.id || !session.url) return json({ error: "payment_provider_error" }, 502);
  await env.DB.prepare("UPDATE pay_orders SET stripe_session_id = ?, updated_at = ? WHERE id = ?").bind(String(session.id), new Date().toISOString(), orderId).run();

  const headers = new Headers({ Location: String(session.url), "Cache-Control": "no-store" });
  if (setGuest && guestToken) headers.append("Set-Cookie", GUEST_COOKIE + "=" + guestToken + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000");
  return new Response(null, { status: 303, headers });
}

async function handleReturn(request, env) {
  if (isCrawler(request)) return json({ error: "crawler_blocked" }, 403);
  const origin = new URL(request.url).origin;
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id");
  if (!sessionId) return Response.redirect(`${origin}/pricing/?checkout=missing`, 302);
  if (!env.DB) return Response.redirect(`${origin}/pricing/?checkout=storage_unavailable`, 302);
  const res = await stripeCall(env, `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (res.notConnected) return Response.redirect(`${origin}/?checkout=payment_not_connected`, 302);
  if (!res.ok || !res.data?.id) return Response.redirect(`${origin}/pricing/?checkout=unverifiable`, 302);
  const session = res.data;
  if (!modeMatchesObject(session, env)) return Response.redirect(`${origin}/pricing/?checkout=wrong_environment`, 302);
  const match = await orderForSession(env, session);
  if (!match?.ok || !match.order) {
    return Response.redirect(`${origin}/pricing/?checkout=${encodeURIComponent(match?.reason || "order_mismatch")}`, 302);
  }
  const order = match.order;
  if (String(session.payment_status || "") !== "paid") {
    return Response.redirect(`${origin}/pricing/?checkout=unpaid`, 302);
  }
  const user = await sessionUser(env, request);
  if (order.user_id) {
    if (!user || String(user.id) !== String(order.user_id)) {
      return Response.redirect(`${origin}/pricing/?checkout=wrong_buyer`, 302);
    }
  } else if (user) {
    return Response.redirect(`${origin}/pricing/?checkout=wrong_buyer`, 302);
  } else {
    const guest = cookieValue(request, GUEST_COOKIE) || "";
    if (order.guest_token && guest && guest !== String(order.guest_token)) {
      return Response.redirect(`${origin}/pricing/?checkout=wrong_buyer`, 302);
    }
  }
  const grant = await grantPaidOrder(env, order, session);
  if (grant?.refunded) return Response.redirect(`${origin}/pricing/?checkout=refunded`, 302);
  return Response.redirect(`${origin}/?upgraded=${encodeURIComponent(order.tier)}`, 302);
}

async function verifyStripeSignature(request, env, payload) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return false;
  const header = request.headers.get("Stripe-Signature") ?? "";
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2).map((s, i) => (i === 0 ? s.trim() : s))));
  const timestamp = parts.t;
  const given = parts.v1;
  if (!timestamp || !given) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 600) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return expected === given;
}

async function handleWebhook(request, env) {
  const payload = await request.text();
  const valid = await verifyStripeSignature(request, env, payload);
  if (!valid) return json({ error: "bad_signature" }, 400);
  let event;
  try { event = JSON.parse(payload); } catch { return json({ error: "bad_payload" }, 400); }
  // The signature above already proved this event is Stripe's; fulfillment is
  // shared with the relay path, which proves it with the relay's own secret.
  return json(await fulfillStripeEvent(event, env));
}

async function currentPlan(env, request) {
  const user = await sessionUser(env, request);
  if (!user || !env.DB) return null;
  const row = await env.DB.prepare(
    "SELECT tier, status, current_period_end FROM pay_subscriptions WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1"
  ).bind(user.id).first();
  return row ?? null;
}

async function handlePlan(request, env) {
  const active = await currentPlan(env, request);
  const user = await sessionUser(env, request);
  return json({
    tiers: TIER_LIMITS,
    user: user ? { email: user.email } : null,
    plan: active ? { tier: active.tier, status: active.status, current_period_end: active.current_period_end } : { tier: "free", status: "active" },
  });
}

async function handlePortal(request, env) {
  const user = await sessionUser(env, request);
  if (env.SALES_PAUSED === "1") return json({ error: "sales_paused" }, 403);
  if (!paymentKey(env)) return json({ error: "payment_not_connected" }, 503);
  if (!user?.stripe_customer_id) return json({ error: "no_billing" }, 404);
  const origin = new URL(request.url).origin;
  const res = await stripeCall(env, "billing_portal/sessions", {
    customer: user.stripe_customer_id,
    return_url: `${origin}/pricing/`,
  });
  if (!res.ok || !res.data?.url) return json({ error: "stripe_error" }, 502);
  return json({ url: res.data.url });
}

// ---- Contact form ------------------------------------------------------------

async function handleContact(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let data;
  try { data = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const message = String(data?.message ?? "").trim();
  const email = String(data?.email ?? "").trim();
  if (!message) return json({ error: "message_required" }, 400);
  if (message.length > 5000) return json({ error: "message_too_long" }, 400);
  if (!email) return json({ error: "email_required" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: "bad_email" }, 400);
  if (!env.DB) return json({ error: "storage_unavailable" }, 503);
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const hourAgo = new Date(Date.now() - 3600000).toISOString();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE ip = ? AND created_at > ?").bind(ip, hourAgo).first();
  if ((recent?.n ?? 0) >= 5) return json({ error: "rate_limited" }, 429);
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, email, message, ip, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), email || null, message, ip, new Date().toISOString()).run();
  return json({ ok: true });
}

// ---- Events ------------------------------------------------------------------

function cleanProps(props) {
  if (!props || typeof props !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(props)) {
    // Aggregate rows carry no identifiers and no checkout references.
    if (/attempt_id|checkout|order|email|token/i.test(k)) continue;
    out[k] = v;
  }
  return out;
}

async function handleEvents(request, env) {
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  let body = null;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
  const items = Array.isArray(body?.events) ? body.events : [body];
  const rows = [];
  for (const item of items) {
    if (!item || typeof item.name !== "string" || !item.name) continue;
    const sid = typeof item.sid === "string" ? item.sid : "";
    const props = cleanProps(item.props);
    if (!sid) delete props.site_session; // aggregate mode: nothing that identifies a visitor
    rows.push({
      id: crypto.randomUUID(),
      name: item.name.slice(0, 80),
      path: typeof item.path === "string" ? item.path.slice(0, 300) : "",
      sid: sid || null,
      props: JSON.stringify(props),
    });
  }
  if (rows.length && env.DB) {
    try {
      const stmts = rows.map((r) =>
        env.DB.prepare("INSERT INTO shipsite_events (id, name, path, sid, props, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(r.id, r.name, r.path, r.sid, r.props, new Date().toISOString())
      );
      await env.DB.batch(stmts);
    } catch (error) {
      console.error(`events store: ${error?.message ?? error}`); // events must never break the page
    }
  }
  return json({ ok: true, accepted: rows.length });
}

// ---- Router ------------------------------------------------------------------

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  try {
    switch (path) {
      case "/api/auth/config":
        return json({ sign_in_ready: googleConfigured(env) });
      case "/api/auth/google/start":
        return handleGoogleStart(request, env);
      case "/api/auth/google/callback":
        return handleGoogleCallback(request, env);
      case "/api/auth/me": {
        const row = await sessionRow(env, request);
        if (!row) return json({ signedIn: false }, 401);
        const owner = await ownerUser(env, row.user_sub);
        const tier = await activePlanTier(env, row.user_sub);
        return json({
          signedIn: true,
          user: {
            email: row.user_email ?? "",
            name: owner?.name ?? "",
            picture: owner?.picture ?? "",
          },
          plan: tier ?? "free",
          subscription: Boolean(tier),
        });
      }
      case "/api/auth/logout": {
        const token = cookieValue(request, SESSION_COOKIE);
        if (token && env.DB) {
          const tokenHash = await sha256Hex(token);
          await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(tokenHash).run();
        }
        const cookies = clearSessionCookies();
        if (isBrowserNavigation(request)) {
          return new Response(null, {
            status: 303,
            headers: { Location: "/", "Set-Cookie": cookies, "Cache-Control": "no-store" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": cookies, "Cache-Control": "no-store" },
        });
      }
      case "/api/pay/checkout":
        return handleCheckout(request, env);
      case "/api/pay/return":
        return handleReturn(request, env);
      case "/api/pay/webhook":
        return handleWebhook(request, env);
      case "/api/pay/plan": {
        const data = await handlePlan(request, env);
        return isBrowserNavigation(request)
          ? humanPage("Plans and limits", ["The free checker runs 30 checks a month with up to 30 references each, right in your browser.", "Pro raises that to 200 checks and 500 references; Lab to 600 and 2000. The 30-day pass unlocks Lab limits for a month.", "See the full comparison on the pricing page."])
          : data;
      }
      case "/api/pay/portal": {
        const data = await handlePortal(request, env);
        return isBrowserNavigation(request)
          ? (data.status === 200 ? Response.redirect(data.url ?? "/", 302) : humanPage("Billing", ["Sign in with Google first — billing management lives with your subscription."]))
          : data;
      }
      case "/api/pay/status": {
        const key = paymentKey(env);
        const live = Boolean(env.PAYMENT_SECRET_KEY?.startsWith("sk_live_") || env.PAYMENT_SECRET_KEY?.startsWith("rk_live_"));
        return json({
          keysBound: Boolean(key),
          mode: env.PAYMENT_SECRET_KEY ? (live ? "live" : "test") : "setup",
          ready: Boolean(key),
          project: env.SHIPSITE_PROJECT_ID ?? null,
          // Checkout charges with inline Stripe price_data (no catalog product ids).
          products: {},
        });
      }
      case "/api/_site/contact":
        return handleContact(request, env);
      case "/api/_site/events":
        return handleEvents(request, env);
      default:
        if (isBrowserNavigation(request)) return humanPage("Page not found", ["There is no page at this address."]);
        return json({ error: "not_found" }, 404);
    }
  } catch (error) {
    console.error(`api ${path}: ${error?.message ?? error}`);
    return json({ error: "internal_error" }, 500);
  }
}
