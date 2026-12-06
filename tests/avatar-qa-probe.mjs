// QA probe: dev studio, Body tab -> Vector render mode; dumps stage state and errors.
// usage: node tests/avatar-qa-probe.mjs <baseUrl>
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const base = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["iPhone 15"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => m.type() === "error" && errs.push("console: " + m.text()));
await p.goto(`${base}/?studio=dev`, { waitUntil: "networkidle" });
await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 });
await p.locator("#avatar").scrollIntoViewIfNeeded();
const studio = p.locator('[data-testid="avatar-studio"]');
await p.waitForTimeout(1500);
console.log("tabs:", await studio.getByRole("tab").allTextContents());
await p.getByRole("tab", { name: "Body" }).click();
console.log("radios:", await p.getByRole("radio").allTextContents());
await p.getByRole("radio", { name: "Vector", exact: true }).click();
await p.waitForTimeout(1500);
console.log("svg in .card:", await studio.locator(".card svg").count(), "svg in studio:", await studio.locator("svg").count());
console.log((await studio.locator(".card").first().innerHTML().catch(() => "NO .card")).slice(0, 500));
console.log("errors", errs);
await b.close();
