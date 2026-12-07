// Interaction test (iPhone 15 emulation). Usage: node tests/interaction.mjs <baseUrl>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const results = [];
const check = (name, ok) => (results.push([name, ok]), console.log(`${ok ? "PASS" : "FAIL"}  ${name}`));
const b = await chromium.launch();

const layerHref = (id) => `document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="${id}"]')?.getAttribute("href") ?? ""`;
const waitLayer = (p, id, test) => p.waitForFunction(new Function(`return (${test})(${layerHref(id)})`), null, { timeout: 6000 }).then(() => true).catch(() => false);

// 0. public studio (default): editor model V4, only working options, static/crop thumbnails
{
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 });
  await p.locator("#avatar").scrollIntoViewIfNeeded();
  const studio = p.locator('[data-testid="avatar-studio"]');
  const stage = studio.locator(".card svg").first();
  await p.waitForFunction(() => document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="base"]'), null, { timeout: 5000 });
  check("public: V4 editor, illustrated stage", (await studio.getAttribute("data-editor")) === "v4" && (await stage.getAttribute("data-render")) === "raster" && (await p.getByRole("radio", { name: "Vector", exact: true }).count()) === 0);
  check("public: Full framing shown but disabled, with an honest note", (await p.getByRole("radio", { name: "Full", exact: true }).isDisabled()) && ((await studio.getByTestId("view-note").textContent()) ?? "").includes("m_full_master"));
  const tabs = await studio.getByRole("tab").allTextContents();
  check(`public: only slots with working options (${tabs.join("/")})`, tabs.join() === "Eyes,Hair,Beard,Top");
  check("public: engine status panel is dev-only", (await studio.getByTestId("engine-status").count()) === 0);
  const expected = { Eyes: ["Dark brown", "Brown", "Amber", "Hazel", "Green", "Blue", "Grey", "Near black"], Hair: ["Textured crop", "Slick back"], Beard: ["Stubble", "Short boxed"], Top: ["Performance tee", "Tech zip hoodie", "Training tank"] };
  let gridOk = true, imgOk = true, plannedHidden = true, targetsOk = true;
  for (const [tab, names] of Object.entries(expected)) {
    await p.getByRole("tab", { name: tab, exact: true }).click();
    await p.waitForTimeout(300);
    const panel = studio.locator('[role="tabpanel"]:not([hidden])');
    const labels = await panel.locator("button[aria-pressed]").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
    if (labels.join() !== names.join()) {
      gridOk = false;
      console.log("   ", tab, labels);
    }
    const thumbs = await panel.locator("button[aria-pressed]").evaluateAll((bs) => bs.map((b) => [b.querySelectorAll("svg").length, b.querySelector("img")?.getAttribute("src") ?? b.querySelector("[data-thumb]")?.dataset.thumb ?? ""]));
    if (!thumbs.every(([svgs, src]) => svgs === 0 && (/\/thumb\/.+\.webp$/.test(src) || src === "crop" || src.startsWith("blob:")))) {
      imgOk = false;
      console.log("   ", tab, thumbs);
    }
    if ((await panel.locator("[data-planned]").count()) > 0 || (await panel.getByTestId("planned-group").count()) > 0) plannedHidden = false;
    const sizes = await panel.locator("button[aria-pressed]").evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)));
    if (!sizes.every((s) => s >= 44)) {
      targetsOk = false;
      console.log("   ", tab, sizes);
    }
  }
  check("public: each slot offers exactly the working options", gridOk);
  check("public: thumbnails are images (manifest tiles or client-side crops), no SVG trees", imgOk);
  check("public: planned options are not listed in public mode", plannedHidden);
  check("public: option tiles are >= 44 px touch targets", targetsOk);
  await p.getByRole("tab", { name: "Hair", exact: true }).click();
  check("public: thumbnails are lazy", (await studio.locator('[role="tabpanel"]:not([hidden]) img').first().getAttribute("loading")) === "lazy");
  check("public: thumbnail served", await studio.locator('[role="tabpanel"]:not([hidden]) img').first().evaluate((im) => fetch(im.src).then((r) => r.ok && r.headers.get("content-type") === "image/webp")));
  const nodes = await studio.evaluate((e) => e.querySelectorAll("*").length);
  check(`public: studio DOM stays small (${nodes} nodes)`, nodes < 700);
  await p.getByRole("tab", { name: "Top", exact: true }).click();
  await p.getByRole("button", { name: "Tech zip hoodie", exact: true }).click();
  check("public: picking an option swaps the illustrated layer", await waitLayer(p, "top", '(h) => h.endsWith("top_hoodie.webp")'));
  await studio.getByRole("button", { name: "Undo" }).click();
  check("public: Undo restores the previous look", await waitLayer(p, "top", '(h) => h === ""'));
  await p.getByRole("tab", { name: "Eyes", exact: true }).click();
  await p.getByRole("button", { name: "Blue", exact: true }).click();
  check("public: derived eye colour draws its iris layer", await waitLayer(p, "eyes", '(h) => /eye_blue\\.webp$/.test(h)'));
  for (let i = 0; i < 6; i++) await studio.getByRole("button", { name: "Randomize" }).click();
  check("public: Randomize stays inside the working options", (await studio.locator('[role="tabpanel"]:not([hidden]) button[aria-pressed="true"]').count()) === 1);
  // thumbnails are created once: switching base and back keeps the very same <img> elements (no re-decode)
  await p.getByRole("tab", { name: "Hair", exact: true }).click();
  await p.getByRole("tab", { name: "Beard", exact: true }).click();
  await p.getByRole("tab", { name: "Top", exact: true }).click();
  await p.waitForTimeout(300);
  const marked = await studio.locator('[role="tabpanel"] img').evaluateAll((ims) => (ims.forEach((i) => (i.__kept = 1)), ims.length));
  await p.getByRole("radio", { name: "Female", exact: true }).click();
  await p.waitForTimeout(500);
  check("public: female studio offers only her working slot (Eyes)", (await studio.getByRole("tab").allTextContents()).join() === "Eyes" && (await p.getByRole("button", { name: "Sports bra" }).count()) === 0);
  check("public: female master shown", await waitLayer(p, "base", '(h) => h.includes("/raster/f/")'));
  await p.getByRole("radio", { name: "Male", exact: true }).click();
  await p.waitForTimeout(500);
  const keptThumbs = await studio.locator('[role="tabpanel"] img').evaluateAll((ims) => [ims.length, ims.filter((i) => i.__kept).length]);
  check(`public: Male → Female → Male keeps the ${marked} male thumbnails (${keptThumbs[1]} reused)`, marked >= 7 && keptThumbs[1] === marked);
  check("public: no runtime errors", errors.length === 0);
  await ctx.close();
}

// 1. dev studio (?studio=dev): planned group, engine status, persistence, import/export + waitlist on iPhone
{
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/?studio=dev`, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 });
  await p.locator("#avatar").scrollIntoViewIfNeeded();
  const studio = p.locator('[data-testid="avatar-studio"]');
  const stage = studio.locator(".card svg").first();
  await p.waitForFunction(() => document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="base"]'), null, { timeout: 5000 });
  check("default stage renders the illustrated master", (await stage.getAttribute("data-render")) === "raster" && (await stage.locator('image[data-layer="base"]').getAttribute("href")).includes("/avatar/raster/m/bust_base.webp"));
  check(
    "only the on-screen layers are fetched at load",
    await p.evaluate(() => {
      const r = performance.getEntriesByType("resource").filter((e) => e.name.includes("/avatar/raster/"));
      return r.length === 1 && r[0].name.endsWith("/m/bust_base.webp");
    }),
  );
  check("illustrated master image loads", await stage.locator("image").first().evaluate((im) => fetch(im.getAttribute("href")).then((r) => r.ok && r.headers.get("content-type") === "image/webp")));
  check("full-body framing disabled while only bust masters exist", await p.getByRole("radio", { name: "Full", exact: true }).isDisabled());
  const devTabs = await studio.getByRole("tab").allTextContents();
  check(`dev: every editor slot is a tab (${devTabs.length})`, devTabs.length === 16 && devTabs.includes("Build"));
  await p.getByRole("tab", { name: "Hair", exact: true }).click();
  const panel = studio.locator('[role="tabpanel"]:not([hidden])');
  const group = panel.getByTestId("planned-group");
  check("dev: planned options sit in a collapsed group, apart from working ones", (await group.count()) === 1 && !(await group.evaluate((d) => d.open)) && (await panel.getByTestId("working-options").locator("[data-planned]").count()) === 0);
  await group.locator("summary").click();
  check("dev: planned options are disabled and name their asset need", (await group.locator("button[data-planned]:not([disabled])").count()) === 0 && ((await group.textContent()) ?? "").includes("m_bust_hair_curls"));
  await panel.getByRole("button", { name: "Slick back", exact: true }).click();
  check("illustrated hairstyle adds its own image layer", await waitLayer(p, "hairFront", '(h) => h.includes("/raster/m/hair_slick.webp")'));
  check("hair layer image is served", await stage.locator('image[data-layer="hairFront"]').evaluate((im) => fetch(im.getAttribute("href")).then((r) => r.ok)));
  await p.getByRole("tab", { name: "Beard", exact: true }).click();
  await studio.locator('[role="tabpanel"]:not([hidden])').getByRole("button", { name: "Short boxed", exact: true }).click();
  check("slick + short beard: base, beard, hair in order", await p.waitForFunction(() => [...document.querySelectorAll('[data-testid="avatar-studio"] .card svg image')].map((i) => i.dataset.layer).join() === "base,beard,hairFront", null, { timeout: 5000 }).then(() => true).catch(() => false));
  await p.getByRole("tab", { name: "Top", exact: true }).click();
  await studio.locator('[role="tabpanel"]:not([hidden])').getByRole("button", { name: "Training tank", exact: true }).click();
  check("tank swaps in the reduced base", await waitLayer(p, "base", '(h) => h.endsWith("bust_base_tank.webp")'));
  await p.getByRole("tab", { name: "Build", exact: true }).click();
  check("dev: a slot without working options shows no choice tiles", (await studio.locator('[role="tabpanel"]:not([hidden]) button[aria-pressed]').count()) === 0);
  await p.getByRole("tab", { name: "Eyes", exact: true }).click();
  check("Face section moves the camera to a close-up", Number(((await stage.getAttribute("viewBox")) ?? "").split(" ")[2]) < 700);
  await studio.getByTestId("engine-status").locator("summary").click();
  check("dev: engine status says breathing is a rigid lift and there is no blink overlay", /rigid lift/.test((await studio.getByTestId("engine-status").textContent()) ?? "") && /no eyes-closed overlay/.test((await studio.getByTestId("engine-status").textContent()) ?? ""));
  await p.getByRole("radio", { name: "Female", exact: true }).click();
  check("female master swaps in", await waitLayer(p, "base", '(h) => h.includes("/raster/f/")'));
  check("female base hides the beard slot", (await p.getByRole("tab", { name: "Beard", exact: true }).count()) === 0);
  await p.getByRole("tab", { name: "Eyes", exact: true }).click();
  await studio.locator('[role="tabpanel"]:not([hidden])').getByRole("button", { name: "Green", exact: true }).click();
  // persistence
  await p.waitForTimeout(500);
  const saved = await p.evaluate(() => localStorage.getItem("evolv.avatar.v1"));
  check("avatar autosaved to localStorage", !!saved && JSON.parse(saved).avatar.gender === "f" && JSON.parse(saved).avatar.eyeColor === "#46653F");
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 }).catch(() => {});
  check("saved avatar restored after reload", (await p.getByRole("radio", { name: "Female" }).getAttribute("aria-checked")) === "true");
  check("restored eye colour drawn", await waitLayer(p, "eyes", '(h) => /eye_green\\.webp$/.test(h)'));
  // export
  await studio.scrollIntoViewIfNeeded();
  const [dl] = await Promise.all([p.waitForEvent("download"), studio.getByRole("button", { name: "Export" }).click()]);
  const fs = await import("node:fs");
  const exported = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
  check("export downloads versioned JSON", dl.suggestedFilename() === "evolv-avatar.json" && exported.schema === "evolv.avatar" && exported.version === 1);
  // import (file) with a bad field → warning, rest applied
  const payload = { schema: "evolv.avatar", version: 1, avatar: { ...exported.avatar, gender: "m", beard: "full", hair: "nope" } };
  await p.setInputFiles('[data-testid="import-file"]', { name: "a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(payload)) });
  await p.waitForTimeout(300);
  check("import applies the file", (await p.getByRole("radio", { name: "Male", exact: true }).getAttribute("aria-checked")) === "true");
  check("import reports repaired fields", ((await studio.getByRole("status").textContent()) ?? "").includes("fix"));
  check("dev: imported values the art cannot draw are reported", ((await studio.getByTestId("render-note").textContent()) ?? "").includes("Not illustrated yet"));
  await studio.getByRole("button", { name: "Paste JSON" }).click();
  await p.getByLabel("Avatar JSON").fill("{oops");
  await studio.getByRole("button", { name: "Apply JSON" }).click();
  check("invalid JSON is rejected with a message", ((await studio.getByRole("status").textContent()) ?? "").length > 5 && (await p.getByRole("radio", { name: "Male", exact: true }).getAttribute("aria-checked")) === "true");
  // nav stays out of the way over the studio (v0.2 fix preserved)
  await studio.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY + 40));
  await p.waitForTimeout(900);
  check("mobile nav hides over the avatar studio", (await p.locator("nav[data-hidden]").getAttribute("data-hidden")) === "true");
  check("no runtime errors in the studio", errors.length === 0);
  // waitlist
  await p.locator("#waitlist").scrollIntoViewIfNeeded();
  await p.fill("#wl-email", "test@example.com");
  await p.getByRole("button", { name: "Join the waitlist" }).click();
  await p.waitForTimeout(800);
  check("consent required message shown", (await p.locator("#waitlist [role=alert]").textContent())?.includes("confirm"));
  await p.check('input[name="consent"]');
  await p.getByRole("button", { name: "Join the waitlist" }).click();
  await p.waitForTimeout(1000);
  const msg = (await p.locator("#waitlist [role=alert]").textContent()) ?? "";
  check(`honest message when storage not configured ("${msg.slice(0, 40)}…")`, msg.includes("aren't being stored") || process.env.EXPECT_SUPABASE === "1");
  // FAQ
  await p.locator("#faq summary").first().click();
  check("FAQ opens", await p.locator("#faq details").first().evaluate((d) => d.open));
  await ctx.close();
}
// 2. reduced motion: no intro, content visible
{
  const ctx = await b.newContext({ ...devices["iPhone 15"], reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.goto(`${base}/?studio=dev`, { waitUntil: "networkidle" });
  check("reduced motion skips intro", (await p.locator('[data-testid="intro"]').count()) === 0);
  check("hero headline visible", await p.getByRole("heading", { level: 1 }).isVisible());
  await p.locator("#avatar").scrollIntoViewIfNeeded();
  const svg = p.locator('[data-testid="avatar-studio"] .card svg').first();
  await p.waitForTimeout(300);
  const t1 = await svg.evaluate((s) => getComputedStyle(s).transform + "|" + s.getAnimations().length);
  await p.waitForTimeout(800);
  check("reduced motion: avatar does not animate (no breathing animation)", t1 === (await svg.evaluate((s) => getComputedStyle(s).transform + "|" + s.getAnimations().length)) && t1.endsWith("|0"));
  await ctx.close();
}
await b.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
