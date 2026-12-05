// Interaction test (iPhone 15 emulation). Usage: node tests/interaction.mjs <baseUrl>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const results = [];
const check = (name, ok) => (results.push([name, ok]), console.log(`${ok ? "PASS" : "FAIL"}  ${name}`));
const b = await chromium.launch();

// 0. public studio (default): illustrated only, static thumbnails, only options that passed QA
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
  check("public: illustrated stage, no Vector renderer offered", (await stage.getAttribute("data-render")) === "raster" && (await p.getByRole("radio", { name: "Vector", exact: true }).count()) === 0);
  check("public: no full-body framing offered", (await p.getByRole("radio", { name: "Full", exact: true }).count()) === 0);
  const tabs = await studio.getByRole("tab").allTextContents();
  check(`public: only illustrated categories (${tabs.join("/")})`, tabs.join() === "Hair,Beard,Top");
  check("public: engine status panel is dev-only", (await studio.locator("details").count()) === 0);
  const expected = { Hair: ["Textured crop", "Slick back"], Beard: ["Stubble", "Short boxed"], Top: ["Performance tee", "Tech zip hoodie", "Training tank"] };
  let gridOk = true;
  let imgOk = true;
  for (const [tab, names] of Object.entries(expected)) {
    await p.getByRole("tab", { name: tab }).click();
    await p.waitForTimeout(250);
    const panel = studio.getByRole("tabpanel");
    const labels = await panel.locator("button[aria-pressed]").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label") || b.textContent.trim()));
    if (labels.join() !== names.join()) {
      gridOk = false;
      console.log("   ", tab, labels);
    }
    const thumbs = await panel.locator("button[aria-pressed]").evaluateAll((bs) => bs.map((b) => [b.querySelectorAll("svg").length, b.querySelector("img")?.getAttribute("src") ?? ""]));
    if (!thumbs.every(([svgs, src]) => svgs === 0 && /\/thumb\/.+\.webp$/.test(src))) {
      imgOk = false;
      console.log("   ", tab, thumbs);
    }
  }
  check("public: each category offers exactly the illustrated options", gridOk);
  check("public: thumbnails are static WebP images (no SVG trees)", imgOk);
  check("public: thumbnails are lazy", (await studio.getByRole("tabpanel").locator("img").first().getAttribute("loading")) === "lazy");
  check("public: thumbnail served", await studio.getByRole("tabpanel").locator("img").first().evaluate((im) => fetch(im.src).then((r) => r.ok && r.headers.get("content-type") === "image/webp")));
  const nodes = await studio.evaluate((e) => e.querySelectorAll("*").length);
  check(`public: studio DOM stays small (${nodes} nodes)`, nodes < 600);
  await p.getByRole("button", { name: "Tech zip hoodie", exact: true }).click();
  await p.waitForFunction(() => (document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="top"]')?.getAttribute("href") ?? "").endsWith("top_hoodie.webp"), null, { timeout: 5000 }).catch(() => {});
  check("public: picking an option swaps the illustrated layer", ((await stage.locator('image[data-layer="top"]').getAttribute("href").catch(() => "")) ?? "").endsWith("top_hoodie.webp"));
  for (let i = 0; i < 6; i++) await studio.getByRole("button", { name: "Randomize" }).click();
  check("public: Randomize stays inside the illustrated options", !((await studio.getByTestId("render-note").textContent()) ?? "").includes("Not illustrated"));
  // thumbnails are created once: switching base and back keeps the very same <img> elements (no re-decode)
  const marked = await studio.locator('[role="tabpanel"] img').evaluateAll((ims) => (ims.forEach((i) => (i.__kept = 1)), ims.length));
  await p.getByRole("radio", { name: "Female", exact: true }).click();
  await p.waitForTimeout(400);
  check("public: female studio has no QA-failed option (Sports bra hidden)", (await studio.getByRole("tab").count()) === 0 && (await p.getByRole("button", { name: "Sports bra" }).count()) === 0 && (await studio.getByTestId("no-options").count()) === 1);
  check("public: female master shown", ((await stage.locator('image[data-layer="base"]').getAttribute("href")) ?? "").includes("/raster/f/"));
  await p.getByRole("radio", { name: "Male", exact: true }).click();
  await p.waitForTimeout(400);
  const keptThumbs = await studio.locator('[role="tabpanel"] img').evaluateAll((ims) => [ims.length, ims.filter((i) => i.__kept).length]);
  check(`public: Male → Female → Male keeps all ${marked} thumbnails (${keptThumbs[1]}/${keptThumbs[0]} reused)`, marked >= 7 && keptThumbs[0] === marked && keptThumbs[1] === marked);
  check("public: no runtime errors", errors.length === 0);
  await ctx.close();
}

// 1. customiser (dev studio: ?studio=dev) + waitlist on iPhone
{
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  await p.goto(`${base}/?studio=dev`, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 });
  await p.locator("#avatar").scrollIntoViewIfNeeded();
  const studio = p.locator('[data-testid="avatar-studio"]');
  const stage = studio.locator(".card svg").first();
  await p.waitForFunction(() => document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="base"]'), null, { timeout: 5000 });
  const vb = () => stage.getAttribute("viewBox");
  const drawing = () => stage.evaluate((s) => [...s.querySelectorAll("path")].map((x) => x.getAttribute("d")).join("").length + ":" + s.querySelectorAll("path").length);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const layersNow = () => stage.locator("image").evaluateAll((ims) => ims.map((i) => i.dataset.layer).join(","));
  // the stage swaps layers once they are decoded (off the main thread): wait for the expected set, then read it
  const settled = async (want, baseEnd = "/bust_base.webp") => {
    await p
      .waitForFunction(
        ([want, baseEnd]) => {
          const ims = [...document.querySelectorAll('[data-testid="avatar-studio"] .card svg image')];
          return ims.map((i) => i.dataset.layer).join(",") === want && (ims[0]?.getAttribute("href") ?? "").endsWith(baseEnd);
        },
        [want, baseEnd],
        { timeout: 5000 },
      )
      .catch(() => {});
    return layersNow();
  };
  // illustrated (raster) mode is the default
  check("default stage renders the illustrated master", (await stage.getAttribute("data-render")) === "raster" && (await stage.locator('image[data-layer="base"]').getAttribute("href")).includes("/avatar/raster/m/bust_base.webp"));
  // loading policy: before any interaction only the layers on screen are fetched (no wholesale preload)
  check(
    "only the on-screen layers are fetched at load",
    await p.evaluate(() => {
      const r = performance.getEntriesByType("resource").filter((e) => e.name.includes("/avatar/raster/"));
      return r.length === 1 && r[0].name.endsWith("/m/bust_base.webp");
    }),
  );
  check("illustrated master image loads", await stage.locator("image").first().evaluate((im) => fetch(im.getAttribute("href")).then((r) => r.ok && r.headers.get("content-type") === "image/webp")));
  check("full-body framing disabled while only bust masters exist", await p.getByRole("radio", { name: "Full", exact: true }).isDisabled());
  await p.getByRole("tab", { name: "Hair" }).click();
  await p.getByRole("button", { name: "Slick back" }).click();
  await settled("base,hairFront");
  check("illustrated hairstyle adds its own image layer", (await stage.locator('image[data-layer="hairFront"]').getAttribute("href")).includes("/raster/m/hair_slick.webp"));
  check("illustrated hairstyle needs no fallback note", !((await studio.getByTestId("render-note").textContent()) ?? "").includes("hairstyle"));
  check("hair layer image is served", await stage.locator('image[data-layer="hairFront"]').evaluate((im) => fetch(im.getAttribute("href")).then((r) => r.ok)));
  check("illustrated options are marked in the grid", (await studio.getByTitle("Illustrated").count()) >= 2);
  // the four hair × beard combinations
  await p.getByRole("tab", { name: "Beard" }).click();
  await p.getByRole("button", { name: "Short boxed" }).click();
  check("slick + short beard: base, beard, hair in order", (await settled("base,beard,hairFront")) === "base,beard,hairFront");
  await p.getByRole("tab", { name: "Hair" }).click();
  await p.getByRole("button", { name: "Textured crop" }).click();
  check("crop + short beard", (await settled("base,beard")) === "base,beard");
  await p.getByRole("tab", { name: "Beard" }).click();
  await p.getByRole("button", { name: "Stubble" }).click();
  check("crop + master stubble (no extra layer)", (await settled("base")) === "base");
  await p.getByRole("tab", { name: "Hair" }).click();
  await p.getByRole("button", { name: "Slick back" }).click();
  check("slick + master stubble", (await settled("base,hairFront")) === "base,hairFront");
  // the 8 hair × beard × top combinations through the UI
  const pick = async (tab, name) => {
    await p.getByRole("tab", { name: tab }).click();
    await p.getByRole("button", { name, exact: true }).click();
  };
  let combosOk = true;
  for (const [hair, h] of [["Textured crop", ""], ["Slick back", "hairFront"]])
    for (const [beard, bd] of [["Stubble", ""], ["Short boxed", "beard"]])
      for (const [top, t] of [["Performance tee", ""], ["Tech zip hoodie", "top"], ["Training tank", "top"]]) {
        await pick("Hair", hair);
        await pick("Beard", beard);
        await pick("Top", top);
        const want = ["base", t, bd, h].filter(Boolean).join(",");
        const got = await settled(want, top === "Training tank" ? "/bust_base_tank.webp" : "/bust_base.webp");
        const base = await stage.locator('image[data-layer="base"]').getAttribute("href");
        if (got !== want || base.endsWith("bust_base_tank.webp") !== (top === "Training tank")) {
          combosOk = false;
          console.log("  combo mismatch", hair, beard, top, got, base);
        }
      }
  check("12 hair × beard × top combinations compose in z-order (tank swaps the base)", combosOk);
  check("tank layer and reduced base are served", await p.evaluate(() => Promise.all(["/avatar/raster/m/top_tank.webp", "/avatar/raster/m/bust_base_tank.webp"].map((u) => fetch(u).then((r) => r.ok))).then((a) => a.every(Boolean))));
  check("hoodie layer image is served", await p.evaluate(() => fetch("/avatar/raster/m/top_hoodie.webp").then((r) => r.ok)));
  await pick("Top", "Performance tee");
  await pick("Hair", "Slick back");
  check("beard layer image is served", await p.evaluate(() => fetch("/avatar/raster/m/beard_short.webp").then((r) => r.ok)));
  await p.getByRole("button", { name: "Buzz cut" }).click();
  await settled("base");
  check("non-illustrated choice is reported, not hidden", ((await studio.getByTestId("render-note").textContent()) ?? "").includes("hairstyle") && (await stage.locator('image[data-layer="hairFront"]').count()) === 0);
  await p.getByRole("button", { name: "Use master look" }).click();
  check("'Use master look' aligns the config with the master", !((await studio.getByTestId("render-note").textContent()) ?? "").includes("Not illustrated yet"));
  const devMarked = await studio.locator('[role="tabpanel"] img').evaluateAll((ims) => (ims.forEach((i) => (i.__kept = 1)), ims.length));
  await p.getByRole("radio", { name: "Female", exact: true }).click();
  check("female master swaps in", (await stage.locator('image[data-layer="base"]').getAttribute("href")).includes("/raster/f/"));
  await pick("Top", "Sports bra");
  check("dev: Sports bra carries the QA badge", await studio.getByRole("button", { name: "Sports bra", exact: true }).evaluate((b) => !!b.querySelector('[title^="Needs correction"]')));
  check("female tank: top layer + reduced female base", (await settled("base,top", "/f/bust_base_tank.webp")) === "base,top" && (await stage.locator('image[data-layer="top"]').getAttribute("href")).endsWith("/f/top_tank.webp"));
  await pick("Top", "Performance tee");
  check("female tee: back to the full master", (await settled("base", "/f/bust_base.webp")) === "base");
  await p.getByRole("button", { name: "Use master look" }).click();
  check("female master look leaves nothing unillustrated", !((await studio.getByTestId("render-note").textContent()) ?? "").includes("Not illustrated yet"));
  await p.getByRole("radio", { name: "Male", exact: true }).click();
  await p.waitForTimeout(300);
  const devKept = await studio.locator('[role="tabpanel"] img').evaluateAll((ims) => ims.filter((i) => i.__kept).length);
  check(`dev: back on Male, the ${devMarked} male thumbnails are the same elements (${devKept} reused)`, devMarked >= 10 && devKept === devMarked);
  await p.getByRole("tab", { name: "Body" }).click();
  await p.getByRole("radio", { name: "Vector", exact: true }).click();
  await p.waitForTimeout(300);
  const full = await vb();
  check("stage renders the layered vector avatar", (await stage.locator("[data-layer]").count()) >= 15);
  await p.getByRole("tab", { name: "Face" }).click();
  await p.waitForTimeout(1300);
  const face = await vb();
  check("Face category moves the camera to a close-up", face !== full && Number(face.split(" ")[2]) < Number(full.split(" ")[2]) / 2);
  await p.getByRole("tab", { name: "Body" }).click();
  await p.waitForTimeout(1300);
  const before = await drawing();
  await p.getByRole("button", { name: "Muscular" }).click();
  check("build option toggles pressed state", (await p.getByRole("button", { name: "Muscular" }).getAttribute("aria-pressed")) === "true");
  check("build option really reshapes the avatar", (await drawing()) !== before);
  await p.getByRole("tab", { name: "Hair" }).click();
  await p.getByRole("radio", { name: "Copper" }).click();
  check("hair colour applied to avatar", (await stage.locator('[data-layer="hairFront"] path[fill="#9A5232"]').count()) > 0);
  // blink / breathing actually animate the rig
  const lid = stage.locator('[data-layer="lidL"]');
  await stage.scrollIntoViewIfNeeded(); // animation pauses offscreen by design
  const samples = new Set();
  for (let i = 0; i < 12; i++) {
    samples.add(await stage.locator('[data-layer="torso"]').getAttribute("transform"));
    await p.waitForTimeout(120);
  }
  check("idle animation updates the rig transforms", samples.size > 3);
  check("eyelids are open at rest (blink rig present)", (await lid.count()) === 1);
  // gender switch
  await p.getByRole("radio", { name: "Female" }).click();
  check("female base hides the beard category", (await p.getByRole("tab", { name: "Beard" }).count()) === 0);
  // persistence
  await p.waitForTimeout(500);
  const saved = await p.evaluate(() => localStorage.getItem("evolv.avatar.v1"));
  check("avatar autosaved to localStorage", !!saved && JSON.parse(saved).avatar.gender === "f" && JSON.parse(saved).avatar.build === "muscular");
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 }).catch(() => {});
  check("saved avatar restored after reload", (await p.getByRole("radio", { name: "Female" }).getAttribute("aria-checked")) === "true");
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
  await p.getByRole("radio", { name: "Vector", exact: true }).click();
  const torso = p.locator('[data-testid="avatar-studio"] .card svg [data-layer="torso"]').first();
  const t1 = await torso.getAttribute("transform");
  await p.waitForTimeout(800);
  check("reduced motion: avatar does not animate", t1 === (await torso.getAttribute("transform")));
  await ctx.close();
}
await b.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
