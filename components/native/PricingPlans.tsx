"use client";

import { useState } from "react";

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

type Period = "monthly" | "yearly";

// Checkout targets from the approved pricing contract (backend/api.mjs PLANS).
const PERIODIC: Record<
  string,
  { monthly: { plan: string; offer: string; cta: keyof PlanStrings }; yearly: { plan: string; offer: string; cta: keyof PlanStrings } }
> = {
  Pro: {
    monthly: { plan: "pro", offer: "pro-monthly", cta: "ctaGetPro" },
    yearly: { plan: "pro-annual", offer: "pro-annual", cta: "ctaGetProYearly" },
  },
  Lab: {
    monthly: { plan: "lab", offer: "lab-monthly", cta: "ctaGetLab" },
    yearly: { plan: "lab-annual", offer: "lab-annual", cta: "ctaGetLabYearly" },
  },
};

const YEARLY_TITLES: Record<string, string> = { "Pro yearly": "Pro", "Lab yearly": "Lab" };

function firstPrice(body: string): string {
  const m = body.match(/\$[\d.,]+/);
  return m ? m[0] : "";
}

/** The plan cards. Pro and Lab each have one card; the billing toggle swaps
 * which period's price, copy and checkout target that card carries. */
export default function PricingPlans({
  items,
  strings,
  selling,
}: {
  items: PlanItem[];
  strings: PlanStrings;
  selling: boolean;
}) {
  const [period, setPeriod] = useState<Period>("monthly");

  const visible = items.filter((it) => {
    const title = it.title ?? "";
    const isYearly = title in YEARLY_TITLES;
    if (period === "yearly") return title !== "Pro" && title !== "Lab";
    return !isYearly;
  });

  return (
    <>
      <div className="cc-billing" data-shipsite-billing>
        <span className="cc-billing-label" id="cc-billing-label">
          {strings.billingLabel}
        </span>
        <div className="cc-billing-switch" role="group" aria-labelledby="cc-billing-label">
          <button
            type="button"
            className="cc-billing-opt"
            aria-pressed={period === "monthly"}
            data-billing-option="monthly"
            onClick={() => setPeriod("monthly")}
          >
            {strings.monthly}
          </button>
          <button
            type="button"
            className="cc-billing-opt"
            aria-pressed={period === "yearly"}
            data-billing-option="yearly"
            onClick={() => setPeriod("yearly")}
          >
            {strings.yearly}
          </button>
        </div>
      </div>

      <div className="cc-plans">
        {visible.map((it) => {
          const title = it.title ?? "";
          const body = String(it.body ?? "");
          const base = YEARLY_TITLES[title] ?? title;
          const periodic = PERIODIC[base];
          const tierKey = periodic ? periodic[period] : null;
          const isFree = base === "Free";
          const isPass = base === "30-Day Pass";
          const featured = base === "Pro";
          const amount = firstPrice(body);
          const cta = isFree
            ? strings.ctaFree
            : isPass
              ? strings.ctaPass30
              : tierKey
                ? strings[tierKey.cta]
                : strings.ctaFree;

          return (
            <article
              key={title}
              className={`cc-plan${featured ? " cc-plan-featured" : ""}`}
              data-tier={tierKey ? tierKey.plan : base.toLowerCase().replace(/\s+/g, "-")}
              data-billing={tierKey ? period : "one-time"}
            >
              <h3 className="cc-plan-name">{title}</h3>
              {amount ? <p className="cc-plan-price">{amount}</p> : null}
              <p className="cc-plan-body">{body}</p>
              {isFree ? (
                <a href="/" className="cc-btn cc-btn-secondary">
                  {cta}
                </a>
              ) : selling && tierKey ? (
                <a
                  href={`/api/pay/checkout?plan=${tierKey.plan}`}
                  className={`cc-btn ${featured ? "cc-btn-primary" : "cc-btn-secondary"}`}
                  rel="nofollow"
                  data-shipsite-checkout
                  data-product={tierKey.plan}
                  data-shipsite-cta
                  data-shipsite-moment="page"
                  data-shipsite-offer={tierKey.offer}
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
            </article>
          );
        })}
      </div>
    </>
  );
}
