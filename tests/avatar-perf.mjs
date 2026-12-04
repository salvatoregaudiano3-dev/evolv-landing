// Avatar studio performance probe (headless Chromium, iPhone 15 emulation).
// Usage: node tests/avatar-perf.mjs <baseUrl> [cpuThrottle]
// Numbers are from a desktop-class CPU in a container (optionally throttled via CDP);
// they are NOT iPhone/Safari measurements.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const throttle = Number(process.argv[3] ?? 1);

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["iPhone 15"] });
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p);
if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
await p.goto(base, { waitUntil: "networkidle" });
await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 15000 }).catch(() => {});
const studio = p.locator('[data-testid="avatar-studio"]');
const stage = studio.locator(".card svg").first();
await stage.scrollIntoViewIfNeeded();
await p.waitForTimeout(800);

const fps = async (ms) =>
  p.evaluate(
    (ms) =>
      new Promise((res) => {
        const ts = [];
        const t0 = performance.now();
        const f = (t) => {
          ts.push(t);
          if (t - t0 < ms) requestAnimationFrame(f);
          else {
            const d = ts.slice(1).map((t, i) => t - ts[i]);
            d.sort((a, b) => a - b);
            res({ fps: +((ts.length - 1) / ((ts.at(-1) - ts[0]) / 1000)).toFixed(1), p95FrameMs: +d[Math.floor(d.length * 0.95)].toFixed(1), worstFrameMs: +d.at(-1).toFixed(1) });
          }
        };
        requestAnimationFrame(f);
      }),
    ms,
  );

const result = { throttle };
result.studioDomNodes = await studio.evaluate((e) => e.querySelectorAll("*").length);
result.stagePaths = await stage.evaluate((s) => s.querySelectorAll("path").length);
result.idle = await fps(3000);

// option change latency: click → next painted frame
const lat = [];
await p.getByRole("tab", { name: "Body" }).click();
for (const name of ["Slim", "Muscular", "Solid", "Athletic"]) {
  await stage.scrollIntoViewIfNeeded();
  const btn = p.getByRole("button", { name, exact: true });
  await btn.evaluate((el) => {
    window.__t = performance.now();
    el.click();
    requestAnimationFrame(() => requestAnimationFrame(() => (window.__lat = performance.now() - window.__t)));
  });
  await p.waitForTimeout(400);
  lat.push(+(await p.evaluate(() => window.__lat)).toFixed(1));
}
result.optionChangeMs = lat;
await stage.scrollIntoViewIfNeeded();
await p.getByRole("radio", { name: "Face", exact: true }).click();
result.cameraOnly = await fps(1000);
await p.waitForTimeout(300);
await p.getByRole("tab", { name: "Body" }).click();
await p.waitForTimeout(1500);
await stage.scrollIntoViewIfNeeded();
await p.getByRole("tab", { name: "Face" }).click();
result.tabSwitchWithCamera = await fps(1000);
const res = await p.evaluate(() =>
  performance
    .getEntriesByType("resource")
    .filter((r) => r.name.includes("/_next/static/chunks/") && r.name.endsWith(".js"))
    .reduce((a, r) => a + (r.transferSize || 0), 0),
);
result.jsTransferKB = +(res / 1024).toFixed(1);
console.log(JSON.stringify(result, null, 2));
await b.close();
