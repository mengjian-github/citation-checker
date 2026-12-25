// The owner's analytics tags, rendered once into the live page.
//
// Shipsite keeps siteConfig.analyticsTags current (owner-accounts.md,
// "Analytics"): GA4, Microsoft Clarity, Google Tag Manager, Cloudflare Web
// Analytics and the site's Plausible instance. This is the one place that
// reads them and appends each vendor's script to document.head — an import
// alone does nothing, and a tag rendered twice reports twice.
//
// Two rules this file exists to hold:
//   * production only. The preview and the dev Worker never load the owner's
//     measurement (NEXT_PUBLIC_BUILD_ENV is "production" only on the compile
//     the deploy workflow runs for the live site).
//   * the vendor bootstrap is ordinary code in the effect, never script text
//     in the export: a page source that holds a vendor address by itself is
//     what the self-containment gate reads, and the addresses here all come
//     from the site's own config (the one exception, Cloudflare's beacon
//     loader, is a fixed vendor URL named in the tag spec).
//
// Every URL this file can write is one of: config's plausible.src, the GA4 /
// Clarity / GTM loaders built from config's ids, Cloudflare's beacon loader.
"use client";

import { useEffect } from "react";
import siteConfig from "../lib/site-config.json";
import { isPreviewDeployment } from "../lib/site-config";

const GA4_SRC = "https://www.googletagmanager.com/gtag/js?id=";
const CLARITY_SRC = "https://www.clarity.ms/tag/";
const GTM_SRC = "https://www.googletagmanager.com/gtm.js?id=";
const CLOUDFLARE_BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

type ScriptKind = "gtag" | "clarity" | "gtm" | "cloudflare" | "plausible";

type TagPlan = {
  kind: ScriptKind;
  src: string;
  async: boolean;
  attrs: Array<[string, string]>;
};

const tags = (siteConfig as { analyticsTags?: AnalyticsTags }).analyticsTags ?? {};

// Read once at module scope: the effect only ever appends, so a re-run of the
// effect must not double-load a tag the head already carries.
const appendOnce = new Set<string>();

function hasScript(src: string): boolean {
  return Array.from(document.head.querySelectorAll("script")).some(
    (script) => (script as HTMLScriptElement).src === src,
  );
}

function appendScript(plan: TagPlan): void {
  if (appendOnce.has(plan.src) || hasScript(plan.src)) return;
  const script = document.createElement("script");
  script.src = plan.src;
  if (plan.async) script.async = true;
  else script.defer = true;
  for (const [name, value] of plan.attrs) script.setAttribute(name, value);
  document.head.appendChild(script);
  appendOnce.add(plan.src);
}

function planTags(): TagPlan[] {
  const plan: TagPlan[] = [];
  if (tags.ga4) {
    plan.push({ kind: "gtag", src: `${GA4_SRC}${tags.ga4}`, async: true, attrs: [] });
  }
  if (tags.clarity) {
    plan.push({ kind: "clarity", src: `${CLARITY_SRC}${tags.clarity}`, async: true, attrs: [] });
  }
  if (tags.gtm) {
    plan.push({ kind: "gtm", src: `${GTM_SRC}${tags.gtm}`, async: true, attrs: [] });
  }
  if (tags.cloudflare) {
    plan.push({
      kind: "cloudflare",
      src: CLOUDFLARE_BEACON_SRC,
      async: true,
      attrs: [["data-cf-beacon", JSON.stringify({ token: tags.cloudflare })]],
    });
  }
  if (tags.plausible?.src) {
    const src = String(tags.plausible.src);
    let https = false;
    try {
      https = new URL(src).protocol === "https:";
    } catch {
      https = false;
    }
    if (https) {
      const attrs: Array<[string, string]> = [];
      if (tags.plausible.domain) attrs.push(["data-domain", tags.plausible.domain]);
      plan.push({ kind: "plausible", src, async: false, attrs });
    }
  }
  return plan;
}

export function AnalyticsTags() {
  useEffect(() => {
    if (isPreviewDeployment()) return;
    const plan = planTags();

    // The vendor bootstraps, as code. Each runs before its own script loads,
    // so the queue exists when the vendor's file evaluates.
    const ga4 = tags.ga4;
    if (plan.some((tag) => tag.kind === "gtag") && ga4) {
      const dataLayer = (window as unknown as { dataLayer?: unknown[] }).dataLayer;
      if (!Array.isArray(dataLayer)) {
        (window as unknown as { dataLayer: unknown[] }).dataLayer = [];
      }
      (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag = function gtag() {
        ((window as unknown as { dataLayer: unknown[] }).dataLayer).push(arguments);
      };
      const gtag = (window as unknown as { gtag: (...args: unknown[]) => void }).gtag;
      gtag("js", new Date());
      gtag("config", ga4);
    }
    if (plan.some((tag) => tag.kind === "clarity") && tags.clarity) {
      const win = window as unknown as {
        clarity?: (...args: unknown[]) => void;
        clarityQ?: unknown[];
      };
      if (typeof win.clarity !== "function") {
        // Clarity's queue: window.clarity = function () { (window.clarity.q =
        // window.clarity.q || []).push(arguments); } — the queue lives on the
        // function object itself, so the vendor's file finds it on load.
        type ClarityQueue = { (...args: unknown[]): void; q?: unknown[] };
        // (declared as ClarityQueue, not typeof clarity: the function
        // expression's own type has no q, and TS narrows the const to it)
        const clarity = function clarity(this: unknown, ...args: unknown[]): void {
          const self = clarity as unknown as { q?: unknown[] };
          (self.q ?? (self.q = [])).push(args);
        } as ClarityQueue;
        win.clarity = clarity;
      }
    }
    if (plan.some((tag) => tag.kind === "gtm") && tags.gtm) {
      const win = window as unknown as { dataLayer?: unknown[] };
      if (!Array.isArray(win.dataLayer)) win.dataLayer = [];
      win.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    }

    for (const tag of plan) appendScript(tag);
  }, []);

  return null;
}
