import { Faq, HeroTool, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter, type ChromeConfig } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import CitationTool from "./CitationTool";
import { SAMPLE_BODY, SAMPLE_REFS } from "@/lib/citations";

type NativeRouteProps = { content: any; config: any };

export default function HomePage({ content, config }: NativeRouteProps) {
  const spec = config.toolSpecs?.[0];
  const s = uiStringsFor(config.language ?? "en");
  const chrome: ChromeConfig = {
    brandName: config.brandName,
    brandLogo: config.brandLogo ?? null,
    nav: config.nav ?? [],
    footerGroups: config.footerGroups ?? [],
    footerNote: config.footerNote ?? null,
  };
  // The tool starts empty: the visitor's own paste is the input (P33). The paired
  // example sits behind "Try a sample" as one explicit action.
  const sections: any[] = content.sections ?? [];

  return (
    <>
      <SiteHeader config={chrome} path="/" />
      <main id="main" className="cc-main">
        <HeroTool title={content.h1} intro={content.heroText} id="citation-check">
          <CitationTool strings={s} initialBody="" initialRefs="" sampleBody={SAMPLE_BODY} sampleRefs={SAMPLE_REFS} />
        </HeroTool>

        {sections.map((sec) => (
          <Section key={sec.id} id={sec.id} title={sec.title} lead={inline(sec.body)}>
            {sec.steps?.length ? (
              <div className="cc-points cc-steps">
                {sec.steps.map((st: any, i: number) => (
                  <div className="cc-point" key={st.title ?? i}>
                    <span className="cc-point-num" aria-hidden="true">{i + 1}</span>
                    <div>
                      {st.title ? <h3>{st.title}</h3> : null}
                      {st.body ? <p>{inline(st.body)}</p> : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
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
            {sec.table ? (
              <figure className="ss-figure">
                <table className="ss-table">
                  {sec.table.caption ? <caption>{sec.table.caption}</caption> : null}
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
          </Section>
        ))}

        {content.faq?.length ? (
          <Section id="faq" title={content.faqTitle ?? "Frequently asked questions"}>
            <Faq items={content.faq.map((f: any) => ({ question: f.question, answer: f.answer }))} />
          </Section>
        ) : null}
      </main>
      <SiteFooter config={chrome} />
    </>
  );
}
