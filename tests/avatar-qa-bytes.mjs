// QA: bytes downloaded under /avatar/raster/ for a public-studio session that clicks every male option of every tab.
// usage: node tests/avatar-qa-bytes.mjs <baseUrl>   (fresh context = cold cache; iPhone 15 and desktop 1440×900 DPR 1)
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const base = process.argv[2];
const b = await chromium.launch();
for (const [vp, opts] of Object.entries({ iphone: { ...devices["iPhone 15"] }, desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } })) {
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  await p.goto(base, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 }).catch(() => {});
  const studio = p.locator('[data-testid="avatar-studio"]');
  await studio.scrollIntoViewIfNeeded();
  await p.waitForTimeout(1000);
  const tabs = await studio.getByRole("tab").allTextContents();
  let clicks = 0;
  for (const t of tabs) {
    await studio.getByRole("tab", { name: t, exact: true }).click();
    await p.waitForTimeout(600);
    const names = await studio.locator('[role="tabpanel"] button:visible').evaluateAll((bs) => bs.map((x) => x.getAttribute("aria-label")));
    for (const name of names) {
      await studio.locator(`[role="tabpanel"] button[aria-label="${name}"]:visible`).first().click();
      clicks++;
      await p.waitForTimeout(400);
    }
  }
  await p.waitForLoadState("networkidle");
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => {
    const es = performance.getEntriesByType("resource").filter((e) => e.name.includes("/avatar/raster/"));
    const sum = (a) => +(a.reduce((s, e) => s + (e.transferSize || 0), 0) / 1024).toFixed(1);
    const thumbs = es.filter((e) => /thumb/.test(e.name));
    const layers = es.filter((e) => !/thumb/.test(e.name));
    return { files: es.length, KB: sum(es), layerFiles: layers.length, layerKB: sum(layers), thumbFiles: thumbs.length, thumbKB: sum(thumbs), layerNames: layers.map((e) => e.name.replace(/^.*\/raster\//, "") + ":" + Math.round(e.transferSize / 1024)) };
  });
  console.log(JSON.stringify({ vp, tabs, clicks, ...r }));
  await ctx.close();
}
await b.close();
