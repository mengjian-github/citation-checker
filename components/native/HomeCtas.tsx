"use client";

type Cta = { label: string; href: string; primary?: boolean; action?: string };

/** The home hero's action line. "Run the sample check" loads the paired
 * example into the tool and runs it in place; the other link navigates. */
export default function HomeCtas({ ctas }: { ctas: Cta[] }) {
  if (!ctas.length) return null;
  return (
    <div className="cc-cta-line">
      {ctas.map((c) => {
        const isSample = c.primary && c.action === "link" && /sample/i.test(c.label);
        if (isSample) {
          return (
            <a
              key={c.label}
              href={c.href}
              className="cc-btn cc-btn-primary"
              data-shipsite-cta
              data-shipsite-moment="hero"
              data-run-sample
              onClick={(e) => {
                e.preventDefault();
                window.dispatchEvent(new CustomEvent("cc:run-sample"));
                document.getElementById("citation-check")?.scrollIntoView({ block: "start", behavior: "smooth" });
              }}
            >
              {c.label}
            </a>
          );
        }
        return (
          <a
            key={c.label}
            href={c.href}
            className={`cc-btn ${c.primary ? "cc-btn-primary" : "cc-btn-secondary"}`}
            data-shipsite-cta
            data-shipsite-moment="hero"
          >
            {c.label}
          </a>
        );
      })}
    </div>
  );
}
