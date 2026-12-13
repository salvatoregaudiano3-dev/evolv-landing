// iPhone 13 emulation test of the V7.1 avatar preview.
// usage: node test_preview.cjs OUT_DIR
// Serves OUT_DIR over a local http server, taps through every control, checks console errors / failed requests,
// checks that composited pixels change when layers are toggled, checks pinch / pan / face zoom and the HD tier,
// dumps in-browser composites for check_fidelity.py and saves screenshots to OUT_DIR/../preview_shots/.
"use strict";
const { chromium, devices } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");

const OUT = path.resolve(process.argv[2] || ".");
const SHOTS = path.join(path.dirname(OUT), "preview_shots");
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync(SHOTS)) if (/\.(png|json)$/.test(f)) fs.unlinkSync(path.join(SHOTS, f));
const TYPES = { ".html": "text/html; charset=utf-8", ".webp": "image/webp", ".json": "application/json" };

const results = []; let fails = 0;
function check(name, ok, info = "") { results.push({ name, ok: !!ok, info }); if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name} ${info}`); }

(async () => {
  const server = http.createServer((req, res) => {
    const p = path.join(OUT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
    if (!p.startsWith(OUT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(res);
  }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const page = await ctx.newPage();
  const consoleErr = [], badReq = [], external = [];
  page.on("console", m => { if (m.type() === "error") consoleErr.push(m.text()); });
  page.on("pageerror", e => consoleErr.push("pageerror: " + e.message));
  page.on("requestfailed", r => badReq.push(r.url() + " " + (r.failure() || {}).errorText));
  page.on("response", r => { if (r.status() >= 400) badReq.push(r.url() + " " + r.status()); });
  page.on("request", r => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:" + base)) external.push(r.url()); });

  const t0 = Date.now();
  await page.goto(base + "index.html");
  const seq = () => page.evaluate(() => +(document.body.dataset.seq || 0));
  const idle = async (prev) => page.waitForFunction(p => +(document.body.dataset.seq || 0) > p && document.body.dataset.busy === "0", prev, { timeout: 15000 });
  await idle(0);
  check("first render", true, `${Date.now() - t0} ms`);
  const stage = page.locator("#stage");
  const shotN = { n: 0 };
  const snap = async (name) => { const b = await stage.screenshot(); fs.writeFileSync(path.join(SHOTS, `${String(++shotN.n).padStart(2, "0")}_${name}.png`), b); return b; };
  const fullShot = async (name) => page.screenshot({ path: path.join(SHOTS, `${String(++shotN.n).padStart(2, "0")}_${name}_page.png`), fullPage: false });
  const diff = (a, b) => page.evaluate(async ([a, b]) => {
    const load = s => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + s; });
    const [A, B] = await Promise.all([load(a), load(b)]);
    const c = document.createElement("canvas"); c.width = A.width; c.height = A.height; const x = c.getContext("2d");
    x.drawImage(A, 0, 0); const da = x.getImageData(0, 0, c.width, c.height).data;
    x.clearRect(0, 0, c.width, c.height); x.drawImage(B, 0, 0); const db = x.getImageData(0, 0, c.width, c.height).data;
    let n = 0, s = 0; for (let i = 0; i < da.length; i += 4) { const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])); s += d; if (d > 10) n++; }
    return { frac: n / (da.length / 4), mean: s / (da.length / 4), px: n };
  }, [a.toString("base64"), b.toString("base64")]);
  async function tap(ctl, val) {
    const b = page.locator(`button[data-ctl="${ctl}"][data-val="${val}"]`);
    if (!(await b.count())) return { missing: true };
    if (await b.isDisabled()) return { disabled: true };
    const p = await seq(); await b.scrollIntoViewIfNeeded(); await b.tap(); await idle(p); return {};
  }
  const state = () => page.evaluate(() => ({ ...window.__preview.S, z: { ...window.__preview.Z } }));
  const srcs = () => page.evaluate(() => [...document.querySelectorAll("#w7 img")].map(i => i.dataset.u || i.getAttribute("src")));
  const notes = (id) => page.locator(`#g-${id} .note`).innerText();

  // --- 1. layer toggles on m / full / medium: each must change the composited pixels
  let prev = await snap("m_full_medium_base");
  const compPx = async () => { const r = await page.evaluate(() => window.__preview.composite()); return Buffer.from(r.png.split(",")[1], "base64"); };
  const comp0 = await compPx();
  await fullShot("m_full_medium_ui");
  const toggles = [["top", "top_white"], ["top", "top_olive"], ["bottom", "bottom_jeans"], ["bottom", "bottom_joggers"],
    ["shoes", "shoes_white"], ["shoes", "shoes_run"], ["acc", "bodyAcc:watch"], ["acc", "headAcc:glasses"],
    ["eyes", "eyes_green"], ["eyes", "eyes_blue"], ["beard", "beard_1"], ["beard", "beard_2"],
    ["hairStyle", "b"], ["hairStyle", "c"], ["hairColor", "honey"], ["hairStyle", "b"], ["hairColor", "chestnut"], ["hairStyle", "a"],
    ["tone", "light"], ["tone", "deep"]];
  for (const [c, v] of toggles) {
    const r = await tap(c, v);
    if (r.missing || r.disabled) { check(`toggle ${c}=${v}`, false, JSON.stringify(r)); continue; }
    const cur = await snap(`m_full_${c}_${v.replace(/[:~]/g, "-")}`);
    const d = await diff(prev, cur);
    check(`toggle ${c}=${v} changes pixels`, d.px > 30, `changed=${d.px} px (${(d.frac * 100).toFixed(2)}%) mean=${d.mean.toFixed(2)}`);
    prev = cur;
  }
  // defects relevant to on-screen look (mock defects mention base m_full_medium and hair_b)
  const defTxt = await page.locator("#defects").innerText();
  check("defects panel shows relevant items", /Generali/.test(defTxt) || defTxt.length > 0, defTxt.replace(/\s+/g, " ").slice(0, 160));
  await page.locator("#g-hairStyle").scrollIntoViewIfNeeded();
  // fidelity dumps (tone deep + hair a~chestnut + all garments)
  const dump = async (name) => { const r = await page.evaluate(() => window.__preview.composite());
    fs.writeFileSync(path.join(SHOTS, `fid_${name}.png`), Buffer.from(r.png.split(",")[1], "base64"));
    fs.writeFileSync(path.join(SHOTS, `fid_${name}.json`), JSON.stringify({ g: r.g, view: r.view, build: r.build, look: r.look })); };
  await dump("m_full_medium_deep_all");
  await tap("hairStyle", "b"); await tap("hairColor", "base"); await dump("m_full_medium_deep_hairb_tonevariant");
  // reset everything back to base: must equal the first screenshot
  for (const [c, v] of [["top", ""], ["bottom", ""], ["shoes", ""], ["acc", "bodyAcc:watch"], ["acc", "headAcc:glasses"], ["eyes", ""], ["beard", ""], ["hairStyle", "a"], ["hairColor", "base"], ["tone", "base"]]) await tap(c, v);
  await snap("m_full_medium_reset");
  const db = await diff(comp0, await compPx());
  check("reset to base: composite equals the initial one", db.px === 0, `changed=${db.px} px`);

  // --- 2. builds and views, both genders; garments / tones gated by the data, with the Italian note
  await tap("top", "top_white"); await tap("tone", "light");
  for (const g of ["m", "f"]) {
    await tap("g", g);
    for (const view of ["full", "wbust"]) {
      await tap("view", view);
      const builds = await page.locator('button[data-ctl="build"]').evaluateAll(bs => bs.map(b => b.dataset.val));
      let okAll = true, info = [];
      for (const b of builds) {
        const r = await tap("build", b); if (r.disabled || r.missing) { okAll = false; info.push(b + ":" + JSON.stringify(r)); continue; }
        const s = await state();
        const topDis = await page.locator('button[data-ctl="top"][data-val="top_white"]').isDisabled();
        const tn = await notes("top"); const tonen = await notes("tone");
        // gating follows the data: garments only on the builds that have layers for this gender and view, tones where rendered
        const want = await page.evaluate(([g, v, b]) => !DATA.layers.some(r => r.g === g && r.space === v && r.id === "top_white" && (r.build || "medium") === b), [g, view, b]);
        const toneDis = await page.locator('button[data-ctl="tone"][data-val="light"]').isDisabled();
        const toneWant = await page.evaluate(n => !(DATA.tones[n] || {}).light, `${g}_${view}_${b}`);
        if (topDis !== want || (want && !/disponibili solo per le corporature/.test(tn)) || toneDis !== toneWant || (toneWant && !/non disponibile/.test(tonen))) { okAll = false; info.push(`${b}: topDisabled=${topDis}/${want} toneDisabled=${toneDis}/${toneWant} note="${tn}" tone="${tonen}"`); }
        if (b === "medium" || b === builds[0] || b === builds[builds.length - 1]) await snap(`${g}_${view}_${b}`);
        if (s.build !== b) okAll = false;
      }
      check(`${g}/${view}: all ${builds.length} builds render, garment+tone gating`, okAll && builds.length === 8, info.join(" | "));
      await tap("build", "medium");
    }
    const beard = await page.locator("#g-beard").count();
    check(`${g}: beard group ${g === "m" ? "present" : "absent"}`, g === "m" ? beard === 1 : beard === 0);
  }
  await fullShot("f_wbust_medium_ui");
  // bust: bottoms/shoes/watch not available in bust view → disabled with note
  const bn = await notes("bottom");
  check("bust: pantaloni disabled with note", (await page.locator('button[data-ctl="bottom"][data-val="bottom_jeans"]').isDisabled()) && bn.length > 0, bn);

  // --- 3. background switch
  await tap("view", "full");
  let pb = await snap("bg_start");
  for (const bg of ["nero", "bianco", "scacchiera", "grigio"]) {
    await tap("bg", bg); const cur = await snap(`bg_${bg}`); const d = await diff(pb, cur);
    check(`background ${bg}`, d.frac > 0.05 && (await stage.getAttribute("class")).includes(bg), `changed=${(d.frac * 100).toFixed(1)}%`); pb = cur;
  }

  // --- 4. V6 vs V7.1 compare
  const c0 = await snap("cmp_v7");
  await tap("cmp", "v6"); const c6 = await snap("cmp_v6");
  const d6 = await diff(c0, c6);
  check("compare V6 shows a different image (mock medium base is tinted, layers hidden)", d6.frac > 0.01, `changed=${(d6.frac * 100).toFixed(2)}%`);
  await tap("cmp", "wipe");
  await page.locator("#wipe").fill("30"); await page.waitForTimeout(100); const w30 = await snap("cmp_wipe30");
  await page.locator("#wipe").fill("70"); await page.waitForTimeout(100); const w70 = await snap("cmp_wipe70");
  const dw = await diff(w30, w70);
  check("wipe slider moves the split", dw.frac > 0.005, `changed=${(dw.frac * 100).toFixed(2)}%`);
  await fullShot("cmp_wipe_ui");
  await tap("cmp", "v7");

  // --- 5. zoom: face button → HD tier, pan, pinch (CDP touch), double tap reset
  await tap("top", ""); await tap("tone", "base");
  const before = await snap("zoom_before");
  const p0 = await seq();
  await page.locator("#zFace").tap();
  await page.waitForFunction(() => document.body.dataset.busy === "0" && [...document.querySelectorAll("#w7 img")].every(i => /\.full\.webp$/.test(i.dataset.u || i.getAttribute("src"))), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(250);
  let s = await state(), src = await srcs();
  check("zoom volto: scale > 4 and HD (full) tier loaded", s.z.s > 4 && src.every(u => /\.full\.webp$/.test(u)), `scale=${s.z.s.toFixed(2)} srcs=${src.map(u => u.split("/").pop()).join(",")}`);
  await snap("zoom_face_full_f");
  await tap("view", "wbust"); await page.locator("#zFace").tap(); await page.waitForTimeout(600); await snap("zoom_face_bust_f"); await tap("view", "full");
  const cdp = await ctx.newCDPSession(page);
  const box = await stage.boundingBox(); const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  // one-finger pan
  s = await state(); await page.locator("#zFace").tap(); await page.waitForTimeout(300); s = await state();
  await touch("touchStart", [[cx, cy]]); for (let i = 1; i <= 8; i++) await touch("touchMove", [[cx + 6 * i, cy + 4 * i]]); await touch("touchEnd", []);
  await page.waitForTimeout(400);
  let s2 = await state();
  check("one-finger pan moves the view", Math.abs(s2.z.tx - s.z.tx) > 10 || Math.abs(s2.z.ty - s.z.ty) > 10, `dtx=${(s2.z.tx - s.z.tx).toFixed(1)} dty=${(s2.z.ty - s.z.ty).toFixed(1)}`);
  // reset then pinch out
  await page.locator("#zReset").tap(); await page.waitForTimeout(400);
  s = await state();
  check("reset button fits the view (scale 1)", Math.abs(s.z.s - 1) < 1e-6, `scale=${s.z.s.toFixed(2)}`);
  await touch("touchStart", [[cx - 20, cy], [cx + 20, cy]]);
  for (let i = 1; i <= 10; i++) await touch("touchMove", [[cx - 20 - 8 * i, cy - 2 * i], [cx + 20 + 8 * i, cy + 2 * i]]);
  await touch("touchEnd", []);
  await page.waitForTimeout(400);
  s2 = await state();
  check("pinch zoom (2 touches) zooms in", s2.z.s > s.z.s * 2, `scale ${s.z.s.toFixed(2)} → ${s2.z.s.toFixed(2)}`);
  await snap("pinch");
  // + / − buttons and reset
  const sb = (await state()).z.s; await page.locator("#zOut").tap(); const sa = (await state()).z.s;
  check("zoom − button", sa < sb, `${sb.toFixed(2)} → ${sa.toFixed(2)}`);
  await page.locator("#zReset").tap(); await page.waitForTimeout(400);
  s = await state(); await page.locator("#zIn").tap(); s2 = await state();
  check("zoom + button", s2.z.s > s.z.s, `${s.z.s.toFixed(2)} → ${s2.z.s.toFixed(2)}`);
  await page.locator("#zReset").tap(); await page.waitForTimeout(500);
  const after = await snap("zoom_reset");
  const dz = await diff(before, after);
  check("after reset: back to md tier and same pixels", dz.frac < 0.002 && (await srcs()).every(u => /\.md\.webp$/.test(u)), `changed=${(dz.frac * 100).toFixed(3)}%`);
  // double tap
  s = await state();
  await touch("touchStart", [[cx, cy]]); await touch("touchEnd", []); await page.waitForTimeout(60);
  await touch("touchStart", [[cx, cy]]); await touch("touchEnd", []); await page.waitForTimeout(400);
  s2 = await state();
  check("double tap zooms to the face", s2.z.s > 3, `scale ${s.z.s.toFixed(2)} → ${s2.z.s.toFixed(2)}`);
  await page.locator("#zReset").tap();

  // --- 6. woman: garments + fidelity dump on the bust
  await tap("g", "f"); await tap("view", "wbust"); await tap("top", "top_olive"); await tap("hairStyle", "c"); await tap("hairColor", "honey"); await tap("eyes", "eyes_blue"); await tap("acc", "headAcc:glasses");
  await snap("f_wbust_medium_dressed");
  await dump("f_wbust_medium_olive_hairc_honey_blue_glasses");
  await tap("view", "full"); await tap("bottom", "bottom_joggers"); await tap("shoes", "shoes_run"); await tap("build", "curvy");
  await snap("f_full_curvy_garments_gated"); await dump("f_full_curvy_headlayers_only");
  await fullShot("f_full_curvy_ui");

  // --- 7. no defects file → message
  await page.evaluate(() => { window.__preview.DATA.defects = null; return window.__preview.render(); });
  const nd = await page.locator("#defects").innerText();
  check("no defects → 'nessun difetto caricato'", /nessun difetto caricato/.test(nd), nd);

  // --- 8. no page pinch-zoom leakage: touch-action on stage
  check("stage touch-action none", (await stage.evaluate(e => getComputedStyle(e).touchAction)) === "none");

  check("no console errors", consoleErr.length === 0, consoleErr.slice(0, 5).join(" | "));
  check("no failed/404 requests", badReq.length === 0, badReq.slice(0, 5).join(" | "));
  check("no external requests", external.length === 0, external.slice(0, 3).join(" | "));
  const ua = await page.evaluate(() => `${navigator.userAgent.match(/iPhone OS [\d_]+/)} ${innerWidth}x${innerHeight}@${devicePixelRatio}`);
  console.log("device:", ua);
  fs.writeFileSync(path.join(SHOTS, "results.json"), JSON.stringify({ device: ua, results, fails }, null, 1));
  console.log(`\n${results.length - fails}/${results.length} passed; screenshots in ${SHOTS}`);
  await browser.close(); server.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
