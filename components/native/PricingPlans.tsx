"use client";

export type PlanItem = { title?: string; body?: string; introLabel?: string };

type PlanStrings = {
  monthly: string;
  yearly: string;
  billingLabel: string;
  ctaFree: string;
  ctaGetPro: string;
  ctaGetProYearly: string;
  ctaGetLab: string;
  ctaGetLabYearly: string;
  ctaPass30: string;
};

type Offer = { monthly: { plan: string; offer: string; cta: keyof PlanStrings }; yearly: { plan: string; offer: string; cta: keyof PlanStrings } };

// Checkout targets from the approved pricing contract (backend/api.mjs PLANS).
const PERIODIC: Record<string, Offer> = {
  Pro: {
    monthly: { plan: "pro", offer: "pro-monthly", cta: "ctaGetPro" },
    yearly: { plan: "pro-annual", offer: "pro-annual", cta: "ctaGetProYearly" },
  },
  Lab: {
    monthly: { plan: "lab", offer: "lab-monthly", cta: "ctaGetLab" },
    yearly: { plan: "lab-annual", offer: "lab-annual", cta: "ctaGetLabYearly" },
  },
};

function firstPrice(body: string): string {
  const m = body.match(/\$\d[\d,]*(?:\.\d+)?/);
  return m ? m[0] : "";
}

function offerBody(body: string, price: string): string {
  // The price is shown large above the sentence; drop the leading "$X. " so
  // the sentence does not repeat it.
  const trimmed = body.replace(/^\s*\$\d[\d,]*(?:\.\d+)?[.,]?\s*/, "");
  return trimmed || body.replace(price, "").trim();
}

type Group = { base: string; offers: { label: string; item: PlanItem }[] };

/** The four plan cards. Pro and Lab each carry their monthly and yearly
 * offer with its own price and checkout action; Free and the 30-Day Pass
 * stay one-action cards. */
export default function PricingPlans({
  items,
  strings,
  selling,
}: {
  items: PlanItem[];
  strings: PlanStrings;
  selling: boolean;
}) {
  const groups: Group[] = [];
  for (const it of items) {
    const title = it.title ?? "";
    const isYearly = /\syearly$/i.test(title);
    const base = isYearly ? title.replace(/\syearly$/i, "") : title;
    let g = groups.find((x) => x.base === base);
    if (!g) {
      g = { base, offers: [] };
      groups.push(g);
    }
    g.offers.push({ label: isYearly ? "yearly" : "monthly", item: it });
  }

  return (
    <div className="cc-plans">
      {groups.map((g) => {
        const base = g.base;
        const isFree = base === "Free";
        const isPass = base === "30-Day Pass";
        const featured = base === "Pro";
        const periodic = PERIODIC[base];
        return (
          <article
            key={base}
            className={`cc-plan${featured ? " cc-plan-featured" : ""}`}
            data-tier={base.toLowerCase().replace(/\s+/g, "-")}
          >
            <h3 className="cc-plan-name">{base}</h3>
            {g.offers.map(({ label, item }) => {
              const body = String(item.body ?? "");
              const price = firstPrice(body);
              const target = periodic
                ? label === "yearly"
                  ? periodic.yearly
                  : periodic.monthly
                : null;
              const cta = isFree
                ? strings.ctaFree
                : isPass
                  ? strings.ctaPass30
                  : target
                    ? strings[target.cta]
                    : strings.ctaFree;
              const multi = g.offers.length > 1;
              return (
                <div
                  key={label}
                  className="cc-offer"
                  data-offer={target ? target.offer : base.toLowerCase().replace(/\s+/g, "-")}
                  data-billing={target ? label : "one-time"}
                >
                  {multi ? (
                    <p className="cc-offer-label">{label === "yearly" ? strings.yearly : strings.monthly}</p>
                  ) : null}
                  {price ? <p className="cc-plan-price">{price}</p> : null}
                  {item.introLabel ? <p className="cc-plan-intro">{item.introLabel}</p> : null}
                  <p className="cc-plan-body">{offerBody(body, price)}</p>
                  {isFree ? (
                    <a href="/" className="cc-btn cc-btn-secondary">
                      {cta}
                    </a>
                  ) : selling && target ? (
                    <a
                      href={`/api/pay/checkout?plan=${target.plan}`}
                      className={`cc-btn ${featured && label !== "yearly" ? "cc-btn-primary" : "cc-btn-secondary"}`}
                      rel="nofollow"
                      data-shipsite-checkout
                      data-product={target.plan}
                      data-shipsite-cta
                      data-shipsite-moment="page"
                      data-shipsite-offer={target.offer}
                    >
                      {cta}
                    </a>
                  ) : selling && isPass ? (
                    <a
                      href="/api/pay/checkout?plan=pass-30"
                      className="cc-btn cc-btn-secondary"
                      rel="nofollow"
                      data-shipsite-checkout
                      data-product="pass-30"
                      data-shipsite-cta
                      data-shipsite-moment="page"
                      data-shipsite-offer="pass-30"
                    >
                      {cta}
                    </a>
                  ) : null}
                </div>
              );
            })}
          </article>
        );
      })}
    </div>
  );
}
