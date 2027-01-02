"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SiteEvents } from "@/components/SiteEvents";
import { buildReport, parseCitations, parseReferences, reportToCsv, type Report } from "@/lib/citations";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";

type Run = { body: string; refs: string; report: Report };

export default function CitationTool({
  strings: t,
  initialBody,
  initialRefs,
  sampleBody,
  sampleRefs,
}: {
  strings: UiStrings;
  initialBody: string;
  initialRefs: string;
  sampleBody: string;
  sampleRefs: string;
}) {
  const [body, setBody] = useState(initialBody);
  const [refs, setRefs] = useState(initialRefs);
  const [status, setStatus] = useState<"idle" | "working" | "result">("idle");
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [resolved, setResolved] = useState<Record<number, number | null>>({});
  const bodyArea = useRef<HTMLTextAreaElement>(null);
  const refsArea = useRef<HTMLTextAreaElement>(null);
  const bodyGutter = useRef<HTMLDivElement>(null);
  const refsGutter = useRef<HTMLDivElement>(null);

  const bodyLines = body.split("\n").length;
  const refsLines = refs.split("\n").length;
  const refEntries = useMemo(() => parseReferences(refs), [refs]);

  function check() {
    if (!body.trim() || !refs.trim()) {
      setError(t.nothingToCheck);
      setStatus("idle");
      return;
    }
    setError(null);
    setStatus("working");
    // The parse is instant; a brief working state keeps the loop honest.
    window.setTimeout(() => {
      const report = buildReport(parseReferences(refs), parseCitations(body), {});
      setRun({ body, refs, report });
      setResolved({});
      setStatus("result");
    }, 220);
  }

  function confirmPick(citIdx: number, pick: number | null) {
    setResolved((prev) => {
      const next = { ...prev, [citIdx]: pick };
      if (run) {
        const report = buildReport(parseReferences(run.refs), parseCitations(run.body), next);
        setRun({ ...run, report });
      }
      return next;
    });
  }

  function loadSample() {
    setBody(sampleBody);
    setRefs(sampleRefs);
    setRun(null);
    setResolved({});
    setStatus("idle");
    setError(null);
  }

  useEffect(() => {
    const onRunSample = () => {
      setBody(sampleBody);
      setRefs(sampleRefs);
      setError(null);
      setStatus("working");
      window.setTimeout(() => {
        const report = buildReport(parseReferences(sampleRefs), parseCitations(sampleBody), {});
        setRun({ body: sampleBody, refs: sampleRefs, report });
        setResolved({});
        setStatus("result");
      }, 220);
    };
    window.addEventListener("cc:run-sample", onRunSample);
    return () => window.removeEventListener("cc:run-sample", onRunSample);
  }, [sampleBody, sampleRefs]);

  function exportCsv() {
    if (!run) return;
    const csv = reportToCsv(run.report, parseReferences(run.refs));
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "citation-check-report.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function gotoLine(area: "body" | "refs", line: number) {
    const el = (area === "body" ? bodyArea : refsArea).current;
    if (!el) return;
    const lines = el.value.split("\n");
    let start = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
    const end = start + (lines[line - 1]?.length ?? 0);
    el.focus({ preventScroll: true });
    el.setSelectionRange(start, end);
    // The browser may still be scrolling the report into view after a quick tap.
    // Center the selection after that paint, unless the user has already moved on.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (document.activeElement !== el || el.selectionStart !== start || el.selectionEnd !== end) return;
      const style = getComputedStyle(el);
      const pitch = Number.parseFloat(style.lineHeight);
      if (style.whiteSpace === "pre" && Number.isFinite(pitch)) {
        const center = Number.parseFloat(style.paddingTop) + (line - 0.5) * pitch;
        el.scrollTop = Math.max(0, center - el.clientHeight / 2);
        el.scrollLeft = 0;
      }
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    }));
  }

  const r = run?.report;
  const statusLine = status === "working" ? t.statusWorking : status === "result" ? t.statusDone : t.statusIdle;

  return (
    <section
      id="apa-citation-check"
      aria-label={t.toolTitle}
      className="ss-tool"
      data-capability="apa-citation-check"
      data-operation="check-citations"
      data-state={status === "idle" ? "idle" : status === "working" ? "working" : "result"}
      data-error={error ?? undefined}
    >
      <SiteEvents />
      <div className="ss-tool-body" data-split="">
        <div className="ss-tool-part">
        <div className="cc-inputs">
          <div className="cc-wells">
            <div className="cc-well">
              <div className="cc-well-head">
                <span className="cc-well-title">{t.bodyLabel}</span>
                <span className="cc-well-count">{bodyLines}</span>
              </div>
              <div className="cc-well-body" style={{ display: "flex" }}>
                <div className="cc-gutter" ref={bodyGutter} aria-hidden="true">
                  {Array.from({ length: Math.max(bodyLines, 4) }, (_, i) => (
                    <span key={i}>{i + 1}</span>
                  ))}
                </div>
                <textarea
                  ref={bodyArea}
                  data-tool-input="body"
                  aria-label={t.bodyLabel}
                  placeholder={t.bodyPlaceholder}
                  value={body}
                  spellCheck={false}
                  onChange={(e) => setBody(e.target.value)}
                  onScroll={(e) => { if (bodyGutter.current) bodyGutter.current.scrollTop = e.currentTarget.scrollTop; }}
                />
              </div>
            </div>
            <div className="cc-well">
              <div className="cc-well-head">
                <span className="cc-well-title">{t.refsLabel}</span>
                <span className="cc-well-count">{refEntries.length}</span>
              </div>
              <div className="cc-well-body" style={{ display: "flex" }}>
                <div className="cc-gutter" ref={refsGutter} aria-hidden="true">
                  {Array.from({ length: Math.max(refsLines, 4) }, (_, i) => (
                    <span key={i}>{i + 1}</span>
                  ))}
                </div>
                <textarea
                  ref={refsArea}
                  data-tool-input="references"
                  aria-label={t.refsLabel}
                  placeholder={t.refsPlaceholder}
                  value={refs}
                  spellCheck={false}
                  onChange={(e) => setRefs(e.target.value)}
                  onScroll={(e) => { if (refsGutter.current) refsGutter.current.scrollTop = e.currentTarget.scrollTop; }}
                />
              </div>
            </div>
          </div>
          <div className="cc-actions">
            <button type="button" className="cc-btn cc-btn-primary cc-run" data-jtbd-action onClick={check} aria-busy={status === "working"}>
              {status === "working" ? t.runWorking : t.run}
            </button>
            <button type="button" className="cc-quiet" data-shipsite-example="sample" onClick={loadSample}>{t.sample}</button>
            <span className="cc-example-credit" data-shipsite-example-credit>{t.sampleCredit}</span>
          </div>
        </div>
        </div>
        <div className="ss-tool-part">
          {r ? (
          <div className="cc-report" data-tool-output>
            <p className="cc-summary">
              <strong className="cc-summary-main">{formatMessage(t.summaryChecked, { n: r.checked })}</strong>
              <span className="cc-summary-counts">
                {formatMessage(t.summaryMatched, { n: r.matched.length })} · {formatMessage(t.summaryMissing, { n: r.missing.length })} · {formatMessage(t.summaryUncited, { n: r.uncited.length })} · {formatMessage(t.summaryAmbiguous, { n: r.ambiguous.length })} · {formatMessage(t.summaryDupes, { n: r.dupes.length })}{r.doiWarnings.length > 0 && <> · {t.doiWarning} ({r.doiWarnings.length})</>}
              </span>
            </p>

            {r.matched.length > 0 && (
            <div className="cc-cat">
              <h3>{t.catMatched} ({r.matched.length})</h3>
              {r.matched.length === 0 ? <p className="cc-none">{t.none}</p> : (
                <ul className="cc-rows">
                  {r.matched.map((m) => (
                    <li key={m.c.idx} className="cc-row" data-kind="matched">
                      <button type="button" className="cc-linenum" onClick={() => gotoLine("body", m.c.line)} aria-label={formatMessage(t.lineLabel, { n: m.c.line })}>{m.c.line}</button>
                      <span className="cc-cite">{m.c.label || m.c.author}, {m.c.year}</span>
                      <span className="cc-ref">{formatMessage(t.matchedTo, { ref: m.ref.author + " (" + m.ref.year + ")" })} <button type="button" className="cc-linenum cc-linenum-soft" onClick={() => gotoLine("refs", m.ref.line)} aria-label={formatMessage(t.refLine, { n: m.ref.line })}>{m.ref.line}</button>{m.confirmed ? <em className="cc-tag">{t.confirmedTag}</em> : null}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            )}

            {r.missing.length > 0 && (
            <div className="cc-cat" data-kind="missing">
              <h3>{t.catMissing} ({r.missing.length})</h3>
              {r.missing.length === 0 ? <p className="cc-none">{t.none}</p> : (
                <ul className="cc-rows">
                  {r.missing.map((m) => (
                    <li key={m.c.idx} className="cc-row">
                      <button type="button" className="cc-linenum cc-linenum-bad" onClick={() => gotoLine("body", m.c.line)} aria-label={formatMessage(t.lineLabel, { n: m.c.line })}>{m.c.line}</button>
                      <span className="cc-cite">{m.c.label || m.c.author}, {m.c.year}</span>
                      <span className="cc-note">{t.missingOf}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            )}

            {r.uncited.length > 0 && (
            <div className="cc-cat" data-kind="uncited">
              <h3>{t.catUncited} ({r.uncited.length})</h3>
              {r.uncited.length === 0 ? <p className="cc-none">{t.none}</p> : (
                <ul className="cc-rows">
                  {r.uncited.map((u) => (
                    <li key={"u" + u.line} className="cc-row">
                      <button type="button" className="cc-linenum cc-linenum-soft" onClick={() => gotoLine("refs", u.line)} aria-label={formatMessage(t.refLine, { n: u.line })}>{u.line}</button>
                      <span className="cc-cite">{u.author}, {u.year}</span>
                      <span className="cc-note cc-trunc" title={u.raw}>{t.uncitedOf}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            )}

            {r.dupes.length > 0 && (
              <div className="cc-cat" data-kind="dupes">
                <h3>{t.catDupes} ({r.dupes.length})</h3>
                <ul className="cc-rows">
                  {r.dupes.map((d, i) => (
                    <li key={"d" + i} className="cc-row">
                      <span className="cc-doi">DOI {d.doi}</span>
                      <span className="cc-note">{formatMessage(t.dupeDoi, { doi: d.doi })}
                        {" "}
                        <button type="button" className="cc-linenum cc-linenum-soft" onClick={() => gotoLine("refs", d.a.line)} aria-label={formatMessage(t.refLine, { n: d.a.line })}>{d.a.line}</button>
                        {" / "}
                        <button type="button" className="cc-linenum cc-linenum-soft" onClick={() => gotoLine("refs", d.b.line)} aria-label={formatMessage(t.refLine, { n: d.b.line })}>{d.b.line}</button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {r.doiWarnings.length > 0 && (
              <div className="cc-cat" data-kind="doi-format">
                <h3>{t.doiWarning} ({r.doiWarnings.length})</h3>
                <ul className="cc-rows">
                  {r.doiWarnings.map((ref) => (
                    <li key={ref.line} className="cc-row">
                      <button type="button" className="cc-linenum cc-linenum-soft" onClick={() => gotoLine("refs", ref.line)} aria-label={formatMessage(t.refLine, { n: ref.line })}>{ref.line}</button>
                      <span className="cc-note">{t.doiHelp}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {r.ambiguous.length > 0 && (
              <div className="cc-cat" data-kind="ambiguous">
                <h3>{t.catAmbiguous} ({r.ambiguous.length})</h3>
                <ul className="cc-rows">
                  {r.ambiguous.map((a) => (
                    <li key={"a" + a.c.idx} className="cc-amb">
                      <div className="cc-row">
                        <button type="button" className="cc-linenum cc-linenum-soft" onClick={() => gotoLine("body", a.c.line)} aria-label={formatMessage(t.lineLabel, { n: a.c.line })}>{a.c.line}</button>
                        <span className="cc-cite">{a.c.label || a.c.author}, {a.c.year}</span>
                        <span className="cc-note">{t.catAmbiguous} — could match:</span>
                      </div>
                      <ul className="cc-picks">
                        {a.cands.map((cd) => (
                          <li key={cd.line}>
                            <button type="button" className="cc-pick" onClick={() => confirmPick(a.c.idx, parseReferences(run!.refs).findIndex((ref) => ref.line === cd.line))}>
                              {formatMessage(t.usePick, { ref: /^[A-Z]$/.test(cd.author.slice(-1)) ? cd.author + "." + " (" + cd.year + ")" : cd.author + " (" + cd.year + ")" })}
                              <span className="cc-pick-line">{formatMessage(t.refLine, { n: cd.line })}</span>
                            </button>
                          </li>
                        ))}
                        <li>
                          <button type="button" className="cc-pick cc-pick-none" onClick={() => confirmPick(a.c.idx, null)}>
                            {t.noMatchPick}
                          </button>
                        </li>
                      </ul>
                    </li>
                  ))}
                </ul>
                <p className="cc-amb-note">{r.ambiguous.length > 0 && r.matched.some((m) => m.confirmed) ? t.resolvedNote : t.ambiguousNote}</p>
              </div>
            )}

            <div className="cc-report-foot noprint">
              <button type="button" className="cc-quiet" onClick={exportCsv} disabled={!r}>{t.exportCsv}</button>
              <button type="button" className="cc-quiet" onClick={() => window.print()}>{t.print}</button>
            </div>
          </div>
        ) : (
          <p className="cc-placeholder" data-tool-output data-state="empty">{t.resultHint}</p>
        )}
        </div>
      </div>
      <p className="cc-status" role="status" aria-live="polite">{statusLine} {t.privacyLine}</p>
    </section>
  );
}
