import { Faq, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter, type ChromeConfig } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import PricingPlans from "./PricingPlans";

type NativeRouteProps = { content: any; config: any };

/**
 * Pricing: the h1 and lead, then the four plan cards (Pro and Lab each carry
 * their monthly and yearly offer with its own checkout action), the comparison
 * table and the FAQ. Sections render in content order.
 */
export default function PricingPage({ content, config }: NativeRouteProps) {
  const s = uiStringsFor(config.language ?? "en");
  const chrome: ChromeConfig = {
    brandName: config.brandName,
    brandLogo: config.brandLogo ?? null,
    nav: config.nav ?? [],
    footerGroups: config.footerGroups ?? [],
    footerNote: config.footerNote ?? null,
  };
  const selling =
    config.publicSalesAllowed !== false &&
    Boolean(config.runtimeRequirements?.requiresBilling ?? config.requiresBilling);
  const sections: any[] = content.sections ?? [];
  const faqItems = (content.faq ?? []).map((f: any) => ({ question: f.question, answer: f.answer }));

  return (
    <>
      <SiteHeader config={chrome} path="/pricing/" />
      <main id="main" className="cc-main">
        <div className="cc-pagehead">
          <h1>{content.h1}</h1>
          {content.heroText ? <p className="cc-lede">{inline(content.heroText)}</p> : null}
        </div>

        {sections.map((sec) => (
          <Section key={sec.id} id={sec.id} title={sec.title} lead={inline(sec.body)}>
            {sec.items?.length ? <PricingPlans items={sec.items} strings={s} selling={selling} /> : null}
            {sec.items?.length && sec.ctaNote ? (
              <p className="cc-plan-fine">{inline(sec.ctaNote)}</p>
            ) : null}
            {sec.table ? (
              <figure className="ss-figure ss-scroll">
                {sec.table.caption ? <figcaption className="cc-table-caption">{sec.table.caption}</figcaption> : null}
                <table className="ss-table">
                  <thead>
                    <tr>
                      {(sec.table.columns ?? []).map((c: any) => (
                        <th key={typeof c === "string" ? c : c.label} scope="col">
                          {typeof c === "string" ? c : c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(sec.table.rows ?? []).map((row: any, i: number) => (
                      <tr key={i} data-status={row.status}>
                        {((row.cells ?? row) as any[]).map((cell, j) => (
                          <td key={j}>{inline(String(cell))}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {sec.table.lastCheckedAt ? (
                  <figcaption>
                    Checked <time dateTime={sec.table.lastCheckedAt}>{sec.table.lastCheckedAt.slice(0, 10)}</time>.
                  </figcaption>
                ) : null}
              </figure>
            ) : null}
            {sec.id === "faq" && faqItems.length ? <Faq items={faqItems} /> : null}
          </Section>
        ))}

        {faqItems.length && !sections.some((sec) => sec.id === "faq") ? (
          <Section id="faq" title={content.faqTitle ?? "Frequently asked questions"}>
            <Faq items={faqItems} />
          </Section>
        ) : null}
      </main>
      <SiteFooter config={chrome} />
    </>
  );
}
