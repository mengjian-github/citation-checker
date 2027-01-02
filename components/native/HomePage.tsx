import { Faq, HeroTool, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter, type ChromeConfig } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import CitationTool from "./CitationTool";
import HomeCtas from "./HomeCtas";
import { SAMPLE_BODY, SAMPLE_REFS } from "@/lib/citations";

type NativeRouteProps = { content: any; config: any };

function SectionBody({ sec }: { sec: any }) {
  return (
    <>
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
        <figure className="ss-figure ss-scroll">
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
    </>
  );
}

export default function HomePage({ content, config }: NativeRouteProps) {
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
  const ctas: any[] = Array.isArray(content.ctas) ? content.ctas : [];

  // Rows of two sections on wide screens, in the content array's order; a section
  // carrying a table takes the full row so it stays readable.
  const rows: any[][] = [];
  let pair: any[] = [];
  for (const sec of sections) {
    if (sec.table) {
      if (pair.length) { rows.push(pair); pair = []; }
      rows.push([sec]);
      continue;
    }
    pair.push(sec);
    if (pair.length === 2) { rows.push(pair); pair = []; }
  }
  if (pair.length) rows.push(pair);

  return (
    <>
      <SiteHeader config={chrome} path="/" />
      <main id="main" className="cc-main">
        <HeroTool title={content.h1} intro={content.heroText} id="citation-check">
          <CitationTool strings={s} initialBody="" initialRefs="" sampleBody={SAMPLE_BODY} sampleRefs={SAMPLE_REFS} />
        </HeroTool>

        <div className="cc-cta-line">
          <HomeCtas ctas={ctas} />
        </div>

        <div className="cc-section-rows">
          {rows.map((row, ri) =>
            row.length === 2 ? (
              <div className="cc-row2" key={row[0].id + ri}>
                {row.map((sec) => (
                  <Section key={sec.id} id={sec.id} title={sec.title} lead={inline(sec.body)}>
                    <SectionBody sec={sec} />
                  </Section>
                ))}
              </div>
            ) : (
              <Section key={row[0].id} id={row[0].id} title={row[0].title} lead={inline(row[0].body)}>
                <SectionBody sec={row[0]} />
              </Section>
            )
          )}
        </div>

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
