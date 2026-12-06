// QA: every available raster combination (12 male + 2 female) through the dev studio UI, reduced motion.
// Records the stage layer stack (order, href, geometry) and a stage screenshot per combo, for two viewports.
// usage: node tests/avatar-qa-combos.mjs <baseUrl> <outDir>   → <outDir>/<vp>/<n>.png + <outDir>/layers.json
import { createRequire } from "node:module";
import fs from "node:fs";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const [base, out] = process.argv.slice(2);
const VPS = {
  iphone: { ...devices["iPhone 15"] },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};
const male = [];
for (const hair of ["Textured crop", "Slick back"])
  for (const beard of ["Stubble", "Short boxed"])
    for (const top of ["Performance tee", "Tech zip hoodie", "Training tank"]) male.push({ g: "Male", hair, beard, top });
const combos = [...male, { g: "Female", top: "Performance tee" }, { g: "Female", top: ["Sports bra", "Training tank"] }];
const b = await chromium.launch();
const result = {};
for (const [vp, opts] of Object.entries(VPS)) {
  fs.mkdirSync(`${out}/${vp}`, { recursive: true });
  const ctx = await b.newContext({ ...opts, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/?studio=dev`, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 }).catch(() => {});
  const studio = p.locator('[data-testid="avatar-studio"]');
  const stage = studio.locator(".card svg").first();
  await stage.scrollIntoViewIfNeeded();
  const pick = async (tab, names) => {
    await p.getByRole("tab", { name: tab }).click();
    for (const name of [].concat(names)) {
      const btn = p.getByRole("button", { name, exact: true });
      if (await btn.first().waitFor({ timeout: 4000 }).then(() => 1, () => 0)) return void (await btn.first().click());
    }
    throw new Error(`no option ${names} in ${tab} (${vp}, combo ${i}); visible: ${(await studio.locator("[role=tabpanel] button:visible").allTextContents()).join("/")}`);
  };
  const stack = () =>
    stage.locator("image").evaluateAll((ims) =>
      ims.map((i) => [i.dataset.layer, i.getAttribute("href"), ["x", "y", "width", "height"].map((a) => i.getAttribute(a)).join(" ")].join(" | ")),
    );
  result[vp] = [];
  let i = 0;
  for (const c of combos) {
    await p.getByRole("radio", { name: c.g, exact: true }).click();
    if (c.hair) await pick("Hair", c.hair);
    if (c.beard) await pick("Beard", c.beard);
    await pick("Top", c.top);
    // let the stage swap (it waits for decode) and settle
    let prev = "";
    for (let k = 0; k < 20; k++) {
      await p.waitForTimeout(250);
      const s = (await stack()).join("\n");
      if (s === prev && k > 3) break;
      prev = s;
    }
    await stage.evaluate((s) => Promise.all([...s.querySelectorAll("image")].map((im) => new Promise((r) => { const x = new Image(); x.onload = x.onerror = r; x.src = im.getAttribute("href"); }))));
    await p.waitForTimeout(300);
    await stage.screenshot({ path: `${out}/${vp}/${i}.png`, animations: "disabled" });
    result[vp].push({ i, combo: c, layers: await stack() });
    i++;
  }
  result[vp + "_errors"] = errors;
  await ctx.close();
}
fs.writeFileSync(`${out}/layers.json`, JSON.stringify(result, null, 1));
await b.close();
console.log("done", Object.keys(result));
