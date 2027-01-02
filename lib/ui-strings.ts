// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.

/** Every string the site's code uses, in the primary language. */
const primary = {
  toolTitle: "Citation check",
  bodyLabel: "Paper body",
  refsLabel: "Reference list",
  bodyPlaceholder: "Paste the main text here…",
  refsPlaceholder: "Paste APA references here…",
  run: "Check citations",
  runWorking: "Checking…",
  sample: "Try a sample",
  exportCsv: "Export CSV",
  print: "Print report",
  monthly: "Monthly",
  yearly: "Yearly",
  billingLabel: "Billing period",
  ctaFree: "Check citations free",
  ctaGetPro: "Get Pro",
  ctaGetProYearly: "Get Pro yearly",
  ctaGetLab: "Get Lab",
  ctaGetLabYearly: "Get Lab yearly",
  ctaPass30: "Buy the 30-Day Pass",
  resultHint: "Paste your body and your reference list, press Check citations, and the line-linked report appears here.",
  nothingToCheck: "Paste something in each box first — the body and the reference list.",
  statusIdle: "Ready.",
  statusWorking: "Matching citations against the reference list, in your browser…",
  statusDone: "Check complete — nothing left your browser.",
  summaryChecked: "{n} citations checked",
  catMatched: "Matched",
  catMissing: "Missing references",
  catUncited: "Uncited references",
  catDupes: "Duplicate DOI",
  doiWarning: "Check DOI format",
  doiHelp: "Compare the DOI prefix and suffix with the source. No online lookup was made.",
  catAmbiguous: "Ambiguous",
  none: "None found.",
  lineLabel: "Line {n}",
  refLine: "ref line {n}",
  matchedTo: "→ {ref}",
  confirmedTag: "confirmed",
  usePick: "Confirm: {ref}",
  noMatchPick: "No match — flag missing",
  ambiguousNote: "Ambiguous citations are listed above. Confirm each one — nothing is merged automatically.",
  resolvedNote: "All ambiguities resolved.",
  missingOf: "Cited in the body, but no matching entry in your reference list.",
  uncitedOf: "In your reference list, but never cited in the body.",
  dupeDoi: "Same DOI {doi}:",
  summaryMatched: "{n} matched",
  summaryMissing: "{n} missing",
  summaryUncited: "{n} uncited",
  summaryAmbiguous: "{n} ambiguous",
  summaryDupes: "{n} duplicate-DOI pairs",
  privacyLine: "Both texts are matched entirely in your browser — nothing is uploaded.",
  sampleCredit: "Sample written for this site — no external source.",
} satisfies Record<string, string>;

/** The contact page's form and status words. */
export const contactCopy = {
  formTitle: "Write to us",
  idle: "We usually reply within one working day.",
  emailLabel: "Your email",
  emailPlaceholder: "you@example.com",
  messageLabel: "Your message",
  messagePlaceholder: "What can we help with?",
  sendButton: "Send message",
  sendingButton: "Sending…",
  sending: "Sending your message…",
  stored: "Message stored — we'll reply to your email.",
  error: "That did not go through. Check your connection and try again.",
} as const;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word. A key left out shows the
 * primary text. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
