import { Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter, type ChromeConfig } from "@/components/site/SiteChrome";
import { contactCopy } from "@/lib/ui-strings";
import ContactForm from "./ContactForm";

type NativeRouteProps = { content: any; config: any };

/** The contact page: the form lands where the eye lands, the copy sits under it. */
export default function ContactPage({ content, config }: NativeRouteProps) {
  const s = contactCopy;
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
      <SiteHeader config={chrome} path="/contact/" />
      <main id="main" className="cc-main">
        <div className="cc-pagehead">
          <h1>{content.h1}</h1>
          {content.heroText ? <p className="cc-lede">{inline(content.heroText)}</p> : null}
        </div>
        <section className="cc-contact-band" aria-labelledby="cc-form-title">
          <h2 id="cc-form-title">{s.formTitle}</h2>
          <ContactForm strings={s} />
        </section>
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
          </Section>
        ))}
        <p className="cc-backtool">
          <a href="/">Run a citation check free</a>
        </p>
      </main>
      <SiteFooter config={chrome} />
    </>
  );
}
