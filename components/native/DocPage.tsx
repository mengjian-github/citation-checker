import Link from "next/link";
import { Faq, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter, type ChromeConfig } from "@/components/site/SiteChrome";

export type NativeRouteProps = { content: any; config: any };

/**
 * A prose document page (privacy, terms, cookies, refund): the document is the
 * page — h1 and lead on top, the sections in the approved order, a short way
 * back to the tool at the end. All four legal pages are drawn the same way,
 * so they share this one document layout.
 */
export function DocPage({ content, config, path, closing }: NativeRouteProps & { path: string; closing?: string }) {
  const chrome: ChromeConfig = {
    brandName: config.brandName,
    brandLogo: config.brandLogo ?? null,
    nav: config.nav ?? [],
    footerGroups: config.footerGroups ?? [],
    footerNote: config.footerNote ?? null,
  };
  const sections: any[] = content.sections ?? [];
  return (
    <>
      <SiteHeader config={chrome} path={path} />
      <main id="main" className="cc-main">
        <div className="cc-pagehead">
          <h1>{content.h1}</h1>
          {content.heroText ? <p className="cc-lede">{inline(content.heroText)}</p> : null}
        </div>
        {sections.map((sec) => (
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
            {sec.table ? (
              <figure className="ss-figure">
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
                      <tr key={i}>
                        {((row.cells ?? row) as any[]).map((cell, j) => (
                          <td key={j}>{inline(String(cell))}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </figure>
            ) : null}
          </Section>
        ))}
        {content.faq?.length ? (
          <Section id="faq" title={content.faqTitle ?? "Frequently asked questions"}>
            <Faq items={content.faq.map((f: any) => ({ question: f.question, answer: f.answer }))} />
          </Section>
        ) : null}
        {closing ? (
          <p className="cc-backtool">
            <Link href="/">{closing}</Link>
          </p>
        ) : null}
      </main>
      <SiteFooter config={chrome} />
    </>
  );
}
