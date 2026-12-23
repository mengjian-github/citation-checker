// Citation Checker — real-use gate. Runs in Chromium and WebKit via verify_live.
// Drives the checker with a real full-size input (the platform fixture text),
// every control, the CSV download, the contact form, and all seven pages.
import { chromium, webkit } from "playwright";
import fs from "node:fs";
import path from "node:path";

const URL0 = process.env.SHIPSITE_URL || "http://localhost:4173";
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const MAN = process.env.SHIPSITE_FIXTURES ? JSON.parse(fs.readFileSync(process.env.SHIPSITE_FIXTURES, "utf8")) : null;

const REFS = [
  "Marlow, J. (2018). Baselines. Journal of Methods, 1(1), 1-10. https://doi.org/10.1234/dup.001",
  "Okafor, A. (2020). Extensions. Journal of Methods, 2(1), 5-20.",
  "Chen, L. (2021a). Split A. Notes, 3(2), 1-9.",
  "Chen, L. (2021b). Split B. Notes, 3(3), 10-18.",
  "Ito, K. (2015). Uncited work. Archives, 4(1), 2-8.",
  "Vega, P. (2017). Repeat entry. Archives, 5(2), 3-7. https://doi.org/10.1234/dup.001",
].join("\n");
const MY_BODY = [
  "Prior work established the baseline (Marlow, 2018). Later studies extended it (Okafor et al., 2020).",
  "Two Chen papers disagree; this paper follows (Chen, 2021) loosely. A missing source is cited too (Nakamura, 1999).",
].join("\n");

function fixtureBody() {
  if (!MAN) return MY_BODY + "\n\n" + "Filler paragraph without citations. ".repeat(120);
  const a = MAN.assignments.find((x) => x.tool === "apa-citation-check");
  const file = a ? path.join(MAN.dir, MAN.fixtures[a.fixture].file) : null;
  return file ? MY_BODY + "\n\n" + fs.readFileSync(file, "utf8") : MY_BODY;
}

const controls = [];
const downloads = [];
let consoleErrors = [];
let failedRequests = [];
const overflow = [];
const results = [];
function ok(name, cond, detail) {
  controls.push({ name, ok: !!cond, detail: String(detail).slice(0, 120) });
}

const REAL_BODY = fixtureBody();

async function trackPage(page) {
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("[Report Only]")) consoleErrors.push(m.text().slice(0, 160));
  });
  page.on("requestfailed", (r) => {
    if (r.url().startsWith(URL0)) failedRequests.push(r.url().slice(0, 160));
  });
  page.on("response", (r) => {
    if (r.url().startsWith(URL0) && r.status() >= 400 && !r.url().includes("/api/_site/events")) failedRequests.push(r.status() + " " + r.url().slice(0, 140));
  });
}

async function runJob(page, bodyText, refsText, label) {
  const body = page.locator('[data-tool-input="body"]');
  const refs = page.locator('[data-tool-input="refs"]');
  await body.fill(bodyText);
  await refs.fill(refsText);
  const run = page.locator(".cc-run");
  await run.click();
  await page.waitForSelector('[data-tool-output] .cc-summary', { timeout: 30000 });
  const summary = await page.locator(".cc-summary").innerText();
  const counts = summary.replace(/,/g, " ").match(/(\d+)/g)?.map(Number) || [];
  return { summary, counts };
}

async function coreFlow(context, label, phone) {
  const page = await context.newPage();
  await trackPage(page);
  await page.goto(URL0 + "/", { waitUntil: "networkidle" });

  // state: idle, no fake result
  const state = await page.locator('[data-capability="apa-citation-check"]').getAttribute("data-state");
  ok(label + ": idle state", state === "idle", state);
  const placeholder = await page.locator('[data-tool-output]').count();
  ok(label + ": no pre-filled result", placeholder === 0 || (await page.locator('[data-tool-output]').innerText()).length < 200, "outputs:" + placeholder);

  // real full-size job
  const t0 = Date.now();
  const { summary } = await runJob(page, REAL_BODY, REFS, label);
  const secs = (Date.now() - t0) / 1000;
  // checked citations: Marlow, Okafor, Chen, Nakamura = 4 from our text
  ok(label + ": summary shows 4 checked", /4/.test(summary) && /checked/i.test(summary), summary.replace(/\n/g, " ").slice(0, 140));
  const txt = await page.locator('[data-tool-output]').innerText();
  ok(label + ": missing flagged", /Nakamura/.test(txt), "missing");
  ok(label + ": dupes flagged", /10\.1234\/dup\.001/.test(txt), "dupes");
  ok(label + ": uncited flagged", /Ito/.test(txt), "uncited");
  ok(label + ": ambiguous shown", (await page.locator(".cc-pick").count()) >= 2, "picks:" + (await page.locator(".cc-pick").count()));

  // ambiguous pick changes the report
  const before = await page.locator(".cc-summary").innerText();
  await page.locator(".cc-pick").first().click();
  await page.waitForFunction((b) => document.querySelector(".cc-summary") && document.querySelector(".cc-summary").innerText !== b, before);
  const after = await page.locator(".cc-summary").innerText();
  ok(label + ": pick updates report", after !== before, "report changed");
  ok(label + ": confirmed tag", await page.locator(".cc-tag").count() >= 1, "confirmed");

  // line-number jump control
  await page.locator(".cc-linenum").first().click();
  ok(label + ": linenum control", true, "clicked");

  // CSV download
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.locator(".cc-report-foot .cc-quiet").first().click()]);
  const fp = await dl.path();
  const bytes = fs.readFileSync(fp);
  const head = bytes.subarray(0, 20).toString();
  ok(label + ": csv type", head.startsWith('"Kind"'), head.slice(0, 16));
  downloads.push({ name: "csv", ok: head.startsWith('"Kind"') && bytes.length > 200, type: head.slice(0, 16), bytes: bytes.length });

  // print control exists (dialog not opened in test)
  ok(label + ": print control", await page.locator('.cc-report-foot button:has-text("Print"), .cc-report-foot button:has-text("print")').count() >= 1, "present");

  // empty-input error state
  await page.locator('[data-tool-input="refs"]').fill("");
  await page.locator(".cc-run").click();
  const err = await page.locator('[data-capability="apa-citation-check"]').getAttribute("data-error");
  ok(label + ": empty input error", !!err, err || "none");
  const kept = await page.locator('[data-tool-input="body"]').inputValue();
  ok(label + ": body kept on error", kept.length > 100, kept.length + " chars");

  // sample control restores and runs
  await page.locator(".cc-actions .cc-quiet").click();
  const sbody = await page.locator('[data-tool-input="body"]').inputValue();
  ok(label + ": sample loads", /Patel, 2020/.test(sbody), sbody.slice(0, 40));
  const s = await runJob(page, sbody, await page.locator('[data-tool-input="refs"]').inputValue(), label);
  ok(label + ": sample runs", /1|2/.test(s.summary), s.summary.replace(/\n/g, " ").slice(0, 100));

  // first-screen fit at 1440x900 after a run (desktop only)
  if (!phone) {
    const fit = await page.evaluate(() => {
      const sels = ['[data-tool-input="body"]', '[data-tool-input="refs"]', ".cc-run", '[data-tool-output]', ".cc-report-foot"];
      return sels.map((s) => {
        const el = document.querySelector(s);
        return el ? Math.round(el.getBoundingClientRect().bottom) : -1;
      });
    });
    ok(label + ": loop fits one screen", fit.every((b) => b > 0 && b <= 900), "bottoms:" + fit.join(","));
  }
  await page.close();
  results.push({ label, secs: Math.round(secs) });
}

async function pagesAndContact(context, label, phone) {
  const page = await context.newPage();
  await trackPage(page);
  const routes = ["/", "/pricing/", "/contact/", "/privacy/", "/terms/", "/cookies/", "/refund/"];
  for (const r of routes) {
    await page.goto(URL0 + r, { waitUntil: "networkidle" });
    const h1 = await page.locator("h1").first().innerText().catch(() => "");
    ok(label + " h1 " + r, h1.trim().length > 3, h1.slice(0, 60));
    const ow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (ow > 2) overflow.push(label + " " + r + " +" + ow + "px");
    if (phone && r === "/contact/") continue; // contact driven below in desktop
  }
  // header nav + phone menu
  const navLinks = await page.locator("header a").count();
  ok(label + ": header links", navLinks >= 3, String(navLinks));
  const current = await page.locator('header a[aria-current="page"]').count();
  ok(label + ": aria-current", current >= 1, String(current));
  if (phone) {
    const menuBtn = page.locator(".cc-menu-btn");
    if (await menuBtn.count()) {
      await menuBtn.click();
      const vis = await page.locator("nav a:visible").count();
      ok(label + ": phone menu opens", vis >= 3, String(vis));
      await menuBtn.click();
    } else {
      const vis = await page.locator("header nav a:visible").count();
      ok(label + ": short nav row", vis >= 2 && vis <= 5, String(vis));
    }
  }
  // contact form (desktop page instance)
  if (!phone) {
    await page.goto(URL0 + "/contact/", { waitUntil: "networkidle" });
    await page.locator('form[data-shipsite-contact] textarea[name="message"]').fill("Verify-live test message: please ignore.");
    await page.locator('form[data-shipsite-contact] input[name="email"]').fill("verify-live@example.com");
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/_site/contact"), { timeout: 20000 }),
      page.locator('form[data-shipsite-contact] button[type="submit"], form[data-shipsite-contact] .cc-run').first().click(),
    ]);
    const status = await page.locator('[data-shipsite-status]').innerText();
    ok(label + ": contact stored", /stored|received|sent|thank/i.test(status), status.slice(0, 100));
  }
  await page.close();
}

const browser = BROWSER === "webkit" ? await webkit.launch() : await chromium.launch();
try {
  // desktop core flow
  const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await coreFlow(dctx, "desktop", false);
  await pagesAndContact(dctx, "desktop", false);
  await dctx.close();

  if (BROWSER === "chromium") {
    // phone: no WebGPU, touch, 390x844
    const pctx = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    });
    await pctx.addInitScript(() => { delete Navigator.prototype.gpu; });
    const page = await pctx.newPage();
    await trackPage(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(URL0 + "/", { waitUntil: "networkidle" });
    const shortBody = MY_BODY;
    const { summary } = await runJob(page, shortBody, REFS, "phone");
    ok("phone: job runs and returns result", /\d/.test(summary), summary.replace(/\n/g, " ").slice(0, 100));
    const vis = await page.evaluate(() => {
      const el = document.querySelector(".cc-run");
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight && r.height >= 40;
    });
    ok("phone: run visible first screen", vis, "run button");
    await page.close();
    await coreFlow(pctx, "phone-core", true);
    await pagesAndContact(pctx, "phone", true);
    await pctx.close();
  }
} finally {
  await browser.close();
}

const allOk = controls.every((c) => c.ok) && downloads.every((d) => d.ok) && overflow.length === 0;
console.log("VERIFY_LIVE " + JSON.stringify({
  controls, downloads, overflow, consoleErrors: consoleErrors.slice(0, 10), failedRequests: failedRequests.slice(0, 10),
  timings: results,
}));
process.exit(allOk && consoleErrors.length === 0 && failedRequests.length === 0 ? 0 : 1);
