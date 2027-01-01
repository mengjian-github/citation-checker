# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
- 2027-01-01 · Maker chose build_backend: Make the Stripe/payment backend in backend/api.mjs (and the Worker mount for /api/pay/relay) pass the build check's offline verification, without any live Strip — why: The build check refused the site tree only on backend/api.mjs — the server-side Stripe verification in the return, webhook and relay handlers. All acceptance checks listed are server-route behaviour (shared fulfillStripeEvent, verified sess (from run_95a81a2a-681)

## Open issues
- 2027-01-01 · The first build was blocked only in backend/api.mjs: Stripe checkout return, webhook and relay must verify payment_status=paid, livemode/environment, shipsite_project_id, durable order row, tier, amount, currency and buy — why: Build check excerpt: owner_repository_publish_refused: backend/api.mjs: Check the Stripe return, webhook and relay offline... A completed session can be unpaid... (from run_95a81a2a-681)

## Lessons
_(none yet)_
