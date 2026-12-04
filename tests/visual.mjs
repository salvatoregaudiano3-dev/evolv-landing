// Visual + responsive smoke test. Usage: node tests/visual.mjs <baseUrl> <outDir>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const base = process.argv[2] ?? "http://localhost:3000";
const out = process.argv[3] ?? "test-results";
const sections = ["top", "avatar", "film", "progress", "evolution", "app", "pillars", "coach", "health", "widgets", "world", "philosophy", "waitlist", "faq"];
const targets = [
  { name: "iphone-15", ctx: { ...devices["iPhone 15"] } },
  { name: "iphone-se", ctx: { ...devices["iPhone SE"] } },
  { name: "ipad", ctx: { ...devices["iPad Mini"] } },
  { name: "desktop", ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
];
const only = process.env.ONLY?.split(",");
const failures = [];
const browser = await chromium.launch();
for (const t of targets.filter((t) => !only || only.includes(t.name))) {
  const ctx = await browser.newContext(t.ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(base, { waitUntil: "networkidle" });
  // intro must finish and unlock scroll
  await page.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 }).catch(() => failures.push(`${t.name}: intro did not finish`));
  // scroll through entire page to fire all triggers
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 500) {
    await page.evaluate((y) => window.scrollTo(0, y), y);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(600);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) failures.push(`${t.name}: horizontal overflow ${overflow}px`);
  // body uses overflow-x: clip, so also check that no card/heading is pushed outside the viewport
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll(".card, h1, h2, form")]
      .filter((el) => !el.closest(".phones, .tl-track"))
      .map((el) => [el.className.toString().slice(0, 40), Math.round(el.getBoundingClientRect().right - window.innerWidth)])
      .filter(([, d]) => d > 1),
  );
  if (outside.length) failures.push(`${t.name}: elements outside viewport ${JSON.stringify(outside.slice(0, 5))}`);
  if (errors.length) failures.push(`${t.name}: console errors: ${errors.join(" | ")}`);
  for (const id of process.env.SHOTS === "0" ? [] : sections) {
    const el = await page.$(`#${id}`);
    if (!el) {
      failures.push(`${t.name}: missing section #${id}`);
      continue;
    }
    await el.scrollIntoViewIfNeeded();
    await page.evaluate((id) => document.getElementById(id).scrollIntoView({ block: "start" }), id);
    await page.waitForTimeout(1400);
    await page.screenshot({ path: `${out}/${t.name}-${id}.png` });
  }
  console.log(`${t.name}: height=${h} overflow=${overflow} errors=${errors.length}`);
  await ctx.close();
}
await browser.close();
if (failures.length) {
  console.log("FAILURES:\n" + failures.join("\n"));
  process.exit(1);
}
console.log("visual smoke: OK");
