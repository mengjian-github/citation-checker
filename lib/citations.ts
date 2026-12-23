// Citation & reference cross-check engine.
// Pure TypeScript, no imports: the client tool runs it in the visitor's
// browser (spec execution "client"); nothing is uploaded anywhere.

export interface RefEntry {
  line: number;
  raw: string;
  author: string;
  year: string;
  key: string; // first surname, lowercase
  doi: string;
  hit: boolean;
}

export interface Citation {
  idx: number;
  author: string;
  year: string;
  line: number;
  ctx: string;
}

export interface MatchedItem { c: Citation; ref: RefEntry; confirmed: boolean }
export interface MissingItem { c: Citation }
export interface AmbiguousItem { c: Citation; cands: RefEntry[] }
export interface DupePair { a: RefEntry; b: RefEntry; doi: string }

export interface Report {
  matched: MatchedItem[];
  missing: MissingItem[];
  uncited: RefEntry[];
  dupes: DupePair[];
  ambiguous: AmbiguousItem[];
  checked: number;
}

export function parseReferences(text: string): RefEntry[] {
  const entries: RefEntry[] = [];
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((l, i) => {
    const y = l.match(/\((\d{4}[a-z]?)\)/);
    const doiMatch = l.match(/10\.\d{4,9}\/[^\s,;]+/i);
    const author = l.split(/\(/)[0].replace(/[.,]\s*$/, "").trim();
    const doi = doiMatch ? doiMatch[0].replace(/[.,]$/, "") : "";
    entries.push({
      line: i + 1,
      raw: l,
      author: author || "(no author)",
      year: y ? y[1] : "",
      key: author ? author.split(/[,&]/)[0].trim().toLowerCase() : "",
      doi,
      hit: false,
    });
  });
  return entries;
}

const CITE_RE = /([A-Z][A-Za-z''-]+(?:\s+et\s+al\.?)?(?:\s+(?:and|&)\s+[A-Z][A-Za-z''-]+)?)\s*\((\d{4}[a-z]?)\)|\(([^()]*?\d{4}[a-z]?[^()]*?)\)/g;

export function parseCitations(text: string): Citation[] {
  const items: Citation[] = [];
  const lines = text.split("\n");
  lines.forEach((line, no) => {
    const re = new RegExp(CITE_RE.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const inner = m[3] || "";
      const lead = m[1] || "";
      const parts = (inner || lead).split(";");
      parts.forEach((p) => {
        const part = p.trim();
        if (!part) return;
        const cm = part.match(/([A-Z][A-Za-z''-]+)[^0-9]*(\d{4}[a-z]?)/);
        if (!cm) return;
        items.push({
          idx: items.length,
          author: cm[1],
          year: cm[2],
          line: no + 1,
          ctx: line.trim().slice(0, 120),
        });
      });
    }
  });
  return items.forEach((c, i) => { c.idx = i; }), items;
}

/** resolved maps a citation index to the ref entry line the visitor confirmed,
 *  or null for "no match — flag missing". */
export function buildReport(
  refs: RefEntry[],
  cites: Citation[],
  resolved: Record<number, number | null>,
): Report {
  const matched: MatchedItem[] = [];
  const missing: MissingItem[] = [];
  const ambiguous: AmbiguousItem[] = [];
  refs.forEach((r) => { r.hit = false; });

  const byKey: Record<string, number[]> = {};
  refs.forEach((r, i) => {
    const k = r.key + "|" + r.year;
    (byKey[k] = byKey[k] || []).push(i);
  });

  cites.forEach((c) => {
    if (resolved[c.idx] !== undefined) {
      const pick = resolved[c.idx];
      if (pick != null && refs[pick]) {
        refs[pick].hit = true;
        matched.push({ c, ref: refs[pick], confirmed: true });
      } else {
        missing.push({ c });
      }
      return;
    }
    const cands = (byKey[c.author.toLowerCase() + "|" + c.year] || []).map((i) => refs[i]);
    if (cands.length === 1) {
      cands[0].hit = true;
      matched.push({ c, ref: cands[0], confirmed: false });
    } else if (cands.length > 1) {
      // Year-suffixed entries (2020a/2020b) cited without a suffix are truly
      // ambiguous — never merged silently. Identical unsuffixed years are
      // interchangeable; match the first and let the duplicate-DOI check speak.
      const noSuffix = !/[a-z]$/.test(c.year);
      const allSuffixed = cands.every((r) => /[a-z]$/.test(r.year));
      if (noSuffix && allSuffixed) {
        ambiguous.push({ c, cands });
      } else {
        cands[0].hit = true;
        matched.push({ c, ref: cands[0], confirmed: false });
      }
    } else {
      missing.push({ c });
    }
  });

  const uncited = refs.filter((r) => !r.hit);
  const dupes: DupePair[] = [];
  const seen: Record<string, RefEntry> = {};
  refs.forEach((r) => {
    if (!r.doi) return;
    if (seen[r.doi]) dupes.push({ a: seen[r.doi], b: r, doi: r.doi });
    else seen[r.doi] = r;
  });

  return { matched, missing, uncited, dupes, ambiguous, checked: cites.length };
}

export function reportToCsv(report: Report, refs: RefEntry[]): string {
  const esc = (v: string) => '"' + v.replace(/"/g, '""') + '"';
  const rows: string[][] = [["Kind", "Citation", "Body line", "Reference", "Ref line", "Detail"]];
  report.matched.forEach((m) =>
    rows.push(["Matched", m.c.author + ", " + m.c.year, String(m.c.line), m.ref.author + " (" + m.ref.year + ")", String(m.ref.line), m.confirmed ? "confirmed by reader" : ""]),
  );
  report.missing.forEach((m) =>
    rows.push(["Missing from references", m.c.author + ", " + m.c.year, String(m.c.line), "", "", "no matching entry"]),
  );
  report.uncited.forEach((r) =>
    rows.push(["Uncited reference", "", "", r.author + " (" + r.year + ")", String(r.line), r.raw]),
  );
  report.dupes.forEach((d) =>
    rows.push(["Duplicate DOI", "", "", d.a.author + " (" + d.a.year + ") / " + d.b.author + " (" + d.b.year + ")", d.a.line + "/" + d.b.line, "DOI " + d.doi]),
  );
  report.ambiguous.forEach((a) =>
    rows.push(["Ambiguous", a.c.author + ", " + a.c.year, String(a.c.line), a.cands.map((r) => r.author + " (" + r.year + ", ref line " + r.line + ")").join(" | "), "", "needs confirmation"]),
  );
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

/** Paired example: the small case the page's worked-example section describes. */
export const SAMPLE_BODY =
  "Library usage fell sharply in 2020 and rebounded unevenly afterwards (Lee, 2021), while home reading rose fastest among first-year students (Patel, 2020). These shifts changed how campus study space is planned.";
export const SAMPLE_REFS =
  "Lee, M. (2021). Reading after the pandemic. Journal of Media Studies, 12(3), 45-61.\nKim, S. (2019). Campus libraries as study spaces. Higher Education Review, 8(2), 12-29.";
