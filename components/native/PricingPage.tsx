import { Faq, Plans, PlanCard, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter, type ChromeConfig } from "@/components/site/SiteChrome";

type NativeRouteProps = { content: any; config: any };

// Sign-in and paid checkout are live; each paid tier links to /api/pay/checkout.

const isoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
const longDate = (s: string) => {
  const d = new Date(s + "T12:00:00Z");
  return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
};

export default function PricingPage({ content, config }: NativeRouteProps) {
  const chrome: ChromeConfig = {
    brandName: config.brandName,
    brandLogo: config.brandLogo ?? null,
    nav: config.nav ?? [],
    footerGroups: config.footerGroups ?? [],
    footerNote: config.footerNote ?? null,
  };
  const sections: any[] = content.sections ?? [];
  const plans = sections.find((s) => s.id === "plans") ?? null;
  const rest = sections.filter((s) => s.id !== "plans");
  // Last updated marker (strategy: show_last_updated). The page's own date is
  // the comparison table's observed date; JSON-LD dateModified reads the same
  // source via latestCheckedAt() in PageRenderer.
  const observed = rest.find((s) => s.table?.lastCheckedAt)?.table?.lastCheckedAt ?? "";
  const updated = isoDate(content.updatedAt ?? content.lastUpdated ?? observed);

  return (
    <>
      <SiteHeader config={chrome} path="/pricing/" />
      <main id="main" className="cc-main">
        <div className="cc-pagehead">
          <h1>{content.h1}</h1>
          <p className="cc-lede">{inline(content.heroText)}</p>
          {updated ? (
            <p className="cc-updated">
              Last updated <time dateTime={updated}>{longDate(updated)}</time>
            </p>
          ) : null}
        </div>

        <Section id="plans" title={plans?.title ?? "Plans"} lead={plans ? inline(plans.body) : undefined}>
          <Plans periods={{ month: "Monthly", year: "Yearly", label: "Billing period" }} defaultPeriod="month">
            <PlanCard
              name="Free"
              price="$0"
              period="forever"
              features={[
                "30 checks a month, in your browser",
                "Up to 30 references per check",
                "CSV export of the report",
              ]}
              action={<a href="/" className="cc-btn cc-btn-secondary">Check citations free</a>}
            />
            <PlanCard
              name="Pro"
              featured
              price="$4.99"
              period="first month, then $9.99/mo"
              terms="Intro price for new customers. $8.25/mo billed yearly ($99/yr)."
              features={[
                "Up to 300 references per check",
                "Ambiguous citations resolved in one place",
                "Everything in Free, 200 checks a month",
              ]}
              action={<a href="/api/pay/checkout?plan=pro" data-shipsite-checkout data-product="pro" className="cc-btn cc-btn-primary">Choose Pro</a>}
            />
            <PlanCard
              name="Pro yearly"
              billing="year"
              price="$99"
              period="a year ($8.25/mo)"
              terms="Save $20.92 against twelve monthly payments."
              features={[
                "Everything in Pro monthly",
              ]}
              action={<a href="/api/pay/checkout?plan=pro-annual" data-shipsite-checkout data-product="pro-annual" className="cc-btn cc-btn-primary">Choose Pro yearly</a>}
            />
            <PlanCard
              name="Lab"
              price="$19.99"
              period="a month"
              terms="$199 billed yearly ($16.59/mo)."
              features={[
                "Up to 2,000 references per check",
                "600 checks a month",
                "Everything in Pro",
              ]}
              action={<a href="/api/pay/checkout?plan=lab" data-shipsite-checkout data-product="lab" className="cc-btn cc-btn-primary">Choose Lab</a>}
            />
            <PlanCard
              name="Lab yearly"
              billing="year"
              price="$199"
              period="a year ($16.59/mo)"
              terms="Save $40.88 against twelve monthly payments."
              features={[
                "Everything in Lab monthly",
              ]}
              action={<a href="/api/pay/checkout?plan=lab-annual" data-shipsite-checkout data-product="lab-annual" className="cc-btn cc-btn-primary">Choose Lab yearly</a>}
            />
            <PlanCard
              name="30-Day Pass"
              price="$14.99"
              period="one payment"
              terms="30 days of Lab, then nothing renews."
              features={[
                "Lab limits for one deadline",
                "No subscription to cancel",
              ]}
              action={<a href="/api/pay/checkout?plan=pass-30" data-shipsite-checkout data-product="pass-30" className="cc-btn cc-btn-primary">Choose 30-Day Pass</a>}
            />
          </Plans>
          {plans?.table ? (
            <figure className="ss-figure">
              <table className="ss-table">
                {plans.table.caption ? <caption>{plans.table.caption}</caption> : null}
                <thead>
                  <tr>{(plans.table.columns ?? []).map((c: any) => <th key={String(c)} scope="col">{String(c)}</th>)}</tr>
                </thead>
                <tbody>
                  {(plans.table.rows ?? []).map((row: any, i: number) => (
                    <tr key={i}>{(row.cells ?? row).map((cell: any, j: number) => <td key={j}>{inline(String(cell))}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </figure>
          ) : null}
        </Section>

        {rest.map((sec) => (
          <Section key={sec.id} id={sec.id} title={sec.title} lead={inline(sec.body)}>
            {sec.items?.length ? (
              <div className="cc-points">
                {sec.items.map((it: any) => (
                  <div className="cc-point" key={it.title}>
                    {it.title ? <h3>{it.title}</h3> : null}
                    {it.body ? <p>{inline(it.body)}</p> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </Section>
        ))}

        {content.faq?.length ? (
          <Section id="faq" title={content.faqTitle ?? "Frequently asked questions"}>
            <Faq items={content.faq.map((f: any) => ({ question: f.question, answer: f.answer }))} />
          </Section>
        ) : null}

        <Section id="back-to-tool" title="Before you pay, run a free check">
          <p>
            The free plan is the whole checker in your browser. Try it with your own paper — <a href="/">check citations now</a> — and
            upgrade only when the limits get in your way.
          </p>
        </Section>
      </main>
      <SiteFooter config={chrome} />
    </>
  );
}