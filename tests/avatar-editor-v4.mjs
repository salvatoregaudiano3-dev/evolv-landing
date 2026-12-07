// Avatar Studio V4 editor honesty test (iPhone 15 emulation, 393 × 852, reduced motion so the stage is still).
// Usage: node tests/avatar-editor-v4.mjs <baseUrl> [shotDir]
// For each base (Male, Female), in the dev studio (every slot is a tab):
//  - every WORKING option, when picked, changes the stage image (pixel diff of the stage screenshot > 0);
//  - every PLANNED option is disabled and forcing a click on it changes nothing (config and stage unchanged);
//  - Full framing is disabled while no full master exists.
// Screenshots of each slot at 393 × 852 go to shotDir (default /tmp/v4d/editor).
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const sharp = require("sharp");

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const out = process.argv[3] ?? "/tmp/v4d/editor";
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, extra = "") => (results.push([name, ok]), console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  ${extra}` : ""}`));

/** Number of pixels that differ (any channel by more than 8) between two PNG buffers of the same size. */
async function pixelDiff(a, b) {
  const [ra, rb] = await Promise.all([a, b].map((x) => sharp(x).raw().toBuffer({ resolveWithObject: true })));
  if (ra.info.width !== rb.info.width || ra.info.height !== rb.info.height) return Infinity;
  const c = ra.info.channels;
  let n = 0;
  for (let i = 0; i < ra.data.length; i += c) {
    for (let k = 0; k < 3; k++)
      if (Math.abs(ra.data[i + k] - rb.data[i + k]) > 8) {
        n++;
        break;
      }
  }
  return n;
}

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["iPhone 15"], viewport: { width: 393, height: 852 }, reducedMotion: "reduce" });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.goto(`${base}/?studio=dev`, { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.removeItem("evolv.avatar.v1"));
await p.reload({ waitUntil: "networkidle" });
const studio = p.locator('[data-testid="avatar-studio"]');
await studio.scrollIntoViewIfNeeded();
await p.waitForFunction(() => document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="base"]'), null, { timeout: 8000 });
const stageCard = studio.locator(".card").first();
const layers = () => p.evaluate(() => [...document.querySelectorAll('[data-testid="avatar-studio"] .card svg image')].map((i) => `${i.dataset.layer}:${i.getAttribute("href")}`).join("|"));
const saved = () => p.evaluate(() => localStorage.getItem("evolv.avatar.v1"));
/** wait until the stage's layer list stops changing and its images are decoded, then screenshot it */
async function stageShot() {
  let prev = "";
  for (let i = 0; i < 40; i++) {
    const now = await layers();
    if (now === prev) break;
    prev = now;
    await p.waitForTimeout(150);
  }
  await p.evaluate(() => Promise.all([...document.querySelectorAll('[data-testid="avatar-studio"] .card svg image')].map((i) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = r; im.src = i.getAttribute("href"); }))));
  await p.waitForTimeout(250);
  return stageCard.screenshot();
}

const summary = {};
for (const [g, name] of [["m", "Male"], ["f", "Female"]]) {
  await p.getByRole("radio", { name, exact: true }).click();
  await p.waitForFunction((g) => (document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="base"]')?.getAttribute("href") ?? "").includes(`/raster/${g}/`), g, { timeout: 8000 });
  check(`${name}: Full framing disabled (no full master)`, await p.getByRole("radio", { name: "Full", exact: true }).isDisabled());
  const tabs = await studio.getByRole("tab").allTextContents();
  let working = 0, changed = 0, planned = 0, plannedOk = 0;
  const failed = [];
  for (const tab of tabs) {
    await studio.getByRole("tab", { name: tab, exact: true }).click();
    await p.waitForTimeout(400);
    const panel = studio.locator('[role="tabpanel"]:not([hidden])');
    const opts = await panel.locator("button[aria-pressed]").evaluateAll((bs) => bs.map((b) => [b.getAttribute("aria-label"), b.getAttribute("aria-pressed") === "true"]));
    // start from a non-selected option so every option (selected one included) is measured as a change
    let before = await stageShot();
    const order = [...opts.filter(([, s]) => !s), ...opts.filter(([, s]) => s)];
    for (const [label] of order) {
      working++;
      await panel.getByRole("button", { name: label, exact: true }).click();
      const after = await stageShot();
      const d = await pixelDiff(before, after);
      if (d > 0) changed++;
      else failed.push(`${tab}/${label}`);
      before = after;
    }
    // planned options: disabled, and forcing a click changes nothing
    const group = panel.getByTestId("planned-group");
    if (await group.count()) {
      await group.locator("summary").click();
      const cfg0 = await saved();
      const l0 = await layers();
      const btns = group.locator("button[data-planned]");
      const n = await btns.count();
      planned += n;
      for (let i = 0; i < n; i++) {
        const bt = btns.nth(i);
        if (!(await bt.isDisabled())) continue;
        await bt.click({ force: true, timeout: 1000 }).catch(() => {});
        plannedOk++;
      }
      await p.waitForTimeout(400);
      if ((await saved()) !== cfg0 || (await layers()) !== l0) plannedOk = -1e9;
    }
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${out}/${g}-${tab.replace(/\W+/g, "_")}.png` });
  }
  summary[g] = { tabs: tabs.length, working, changed, planned };
  check(`${name}: every working option changes the stage image (${changed}/${working})`, working > 0 && changed === working, failed.join(", "));
  check(`${name}: planned options are disabled and change nothing (${Math.max(plannedOk, 0)}/${planned})`, planned > 0 && plannedOk === planned);
}
// public studio: no planned option is selectable or listed
await p.goto(`${base}/?studio=public`, { waitUntil: "networkidle" });
await studio.scrollIntoViewIfNeeded();
check("public: no planned option rendered", (await studio.locator("[data-planned]").count()) === 0);
await p.evaluate(() => document.querySelector('[data-testid="avatar-studio"]').scrollIntoView({ block: "start" }));
await p.waitForTimeout(600);
await p.screenshot({ path: `${out}/public-stage.png` });
check("no runtime errors", errors.length === 0, errors.join(" | "));
console.log(JSON.stringify(summary));
await b.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
