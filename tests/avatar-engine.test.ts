import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACCESSORIES,
  BEARDS,
  BOTTOMS,
  BUILDS,
  CLIPS,
  DEFAULTS,
  EXPRESSIONS,
  EYE_SHAPES,
  FACE_SHAPES,
  HAIR_STYLES,
  LAYER_ORDER,
  REST,
  SHOES,
  TOPS,
  blinkAt,
  compose,
  forGender,
  frame,
  fromJSON,
  randomize,
  rigTransforms,
  samplePose,
  sanitize,
  switchGender,
  toJSON,
  type AvatarConfig,
} from "../src/avatar-engine/index.ts";
import { rng } from "../src/avatar-engine/geometry.ts";
import { toSvgString } from "../src/avatar-engine/svg.ts";

const allConfigs = (): AvatarConfig[] => {
  const out: AvatarConfig[] = [];
  for (const g of ["m", "f"] as const) {
    const base = DEFAULTS[g];
    const vary = (key: keyof AvatarConfig, ids: string[]) => ids.forEach((id) => out.push({ ...base, [key]: id }));
    vary("hair", forGender(HAIR_STYLES, g).map((o) => o.id));
    vary("build", BUILDS.map((o) => o.id));
    vary("face", FACE_SHAPES.map((o) => o.id));
    vary("eyes", EYE_SHAPES.map((o) => o.id));
    vary("top", forGender(TOPS, g).map((o) => o.id));
    vary("bottom", forGender(BOTTOMS, g).map((o) => o.id));
    vary("shoes", forGender(SHOES, g).map((o) => o.id));
    vary("expression", EXPRESSIONS.map((o) => o.id));
    if (g === "m") vary("beard", BEARDS.map((o) => o.id));
    out.push({ ...base, accessories: forGender(ACCESSORIES, g).map((o) => o.id) });
  }
  return out;
};

test("config: defaults are already valid (sanitize is a no-op with no warnings)", () => {
  for (const g of ["m", "f"] as const) {
    const r = sanitize(DEFAULTS[g]);
    assert.deepEqual(r.config, DEFAULTS[g]);
    assert.deepEqual(r.warnings, []);
  }
});

test("config: sanitize repairs bad ids, colours and types with warnings", () => {
  const r = sanitize({ gender: "x", hair: "mohawk", skin: "red", accessories: ["watch", "jetpack", 3], eyeColor: "#12345G" });
  assert.equal(r.config.gender, "m");
  assert.equal(r.config.hair, DEFAULTS.m.hair);
  assert.equal(r.config.skin, DEFAULTS.m.skin);
  assert.deepEqual(r.config.accessories, ["watch"]);
  assert.ok(r.warnings.length >= 4, r.warnings.join("|"));
});

test("config: male-only options are dropped for the female base", () => {
  const r = sanitize({ ...DEFAULTS.f, beard: "full", hair: "buzz" });
  assert.equal(r.config.beard, "none");
  assert.notEqual(r.config.hair, "buzz");
});

test("config: JSON round-trip is lossless and versioned", () => {
  const c = { ...DEFAULTS.f, hair: "bob", hairColor: "#8C5A3C", accessories: ["glasses"] };
  const text = toJSON(c);
  const parsed = JSON.parse(text);
  assert.equal(parsed.schema, "evolv.avatar");
  assert.equal(parsed.version, 1);
  const back = fromJSON(text);
  assert.ok("config" in back);
  assert.deepEqual(back.config, c);
});

test("config: fromJSON rejects garbage and foreign schemas", () => {
  assert.ok("error" in fromJSON("not json"));
  assert.ok("error" in fromJSON(JSON.stringify({ schema: "other", version: 1, avatar: {} })));
  assert.ok("error" in fromJSON(JSON.stringify({ schema: "evolv.avatar", version: 99, avatar: {} })));
});

test("config: switchGender keeps colours and swaps incompatible parts", () => {
  const m = { ...DEFAULTS.m, skin: "#8A5A3E", beard: "full", hair: "crop" };
  const f = switchGender(m, "f");
  assert.equal(f.gender, "f");
  assert.equal(f.skin, "#8A5A3E");
  assert.equal(f.beard, "none");
  assert.ok(forGender(HAIR_STYLES, "f").some((o) => o.id === f.hair));
});

test("config: randomize always produces valid configs (seeded)", () => {
  const r = rng(42);
  for (let i = 0; i < 200; i++) {
    const g = i % 2 ? "f" : "m";
    const c = randomize(g, r);
    assert.deepEqual(sanitize(c).warnings, [], JSON.stringify(c));
  }
});

test("compose: deterministic and every layer is in the declared order", () => {
  const a = compose(DEFAULTS.m);
  const b = compose(DEFAULTS.m);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual(
    a.layers.map((l) => l.id),
    [...LAYER_ORDER],
  );
});

test("compose: every catalogue option renders valid geometry and changes the output", () => {
  const seen = new Set<string>();
  for (const c of allConfigs()) {
    const m = compose(c);
    for (const l of m.layers)
      for (const s of l.shapes) {
        assert.ok(!/NaN|undefined|Infinity/.test(s.d), `${l.id} ${JSON.stringify(c)}`);
        if (s.clip) assert.ok(m.clips[s.clip], `missing clip ${s.clip}`);
      }
    seen.add(JSON.stringify(m.layers));
  }
  // distinct configs → distinct drawings (no option is a silent no-op)
  const unique = new Set(allConfigs().map((c) => JSON.stringify(c)));
  assert.equal(seen.size, unique.size);
});

test("compose: colours are tints (hair colour reaches the hair layer)", () => {
  const m = compose({ ...DEFAULTS.m, hairColor: "#ABCDEF" });
  const hair = JSON.stringify(m.layers.find((l) => l.id === "hairFront"));
  assert.ok(hair.includes("#ABCDEF"));
});

test("svg: static serialisation has no NaN and prefixes ids", () => {
  const s = toSvgString(DEFAULTS.f, frame("full", "f"), { idPrefix: "t_" });
  assert.ok(s.startsWith("<svg"));
  assert.ok(!s.includes("NaN"));
  assert.ok(s.includes('id="t_c-head"'));
});

test("frames: female framing follows the smaller rig", () => {
  const [, ym] = frame("face", "m").split(" ").map(Number);
  const [, yf] = frame("face", "f").split(" ").map(Number);
  assert.ok(yf > ym);
});

test("animation: blink is short, bounded and periodic-ish", () => {
  let closedFrames = 0;
  let maxV = 0;
  for (let t = 0; t < 60; t += 1 / 120) {
    const v = blinkAt(t);
    assert.ok(v >= 0 && v <= 1);
    maxV = Math.max(maxV, v);
    if (v > 0.5) closedFrames++;
  }
  assert.ok(maxV > 0.95, "eyes fully close at some point");
  const closedRatio = closedFrames / (60 * 120);
  assert.ok(closedRatio > 0.005 && closedRatio < 0.05, `closed ratio ${closedRatio}`);
});

test("animation: rest pose transforms keep eyes open; clips registry is honest", () => {
  const m = compose(DEFAULTS.m);
  const tr = rigTransforms(m, REST);
  assert.ok(tr.lidL.includes("scale(1 0.001)"));
  const p = samplePose(2, CLIPS.find((c) => c.id === "idle")!.channels!);
  assert.ok(p.breathY <= 0 && p.breathY >= -2.3);
  for (const c of CLIPS) if (c.status === "planned") assert.ok(c.needs && !c.channels, c.id);
});

test("compose: low LOD keeps every layer but draws far fewer strands", () => {
  const c = { ...DEFAULTS.f, hair: "curls" };
  const count = (lod: "high" | "low") => compose(c, { lod }).layers.reduce((a, l) => a + l.shapes.length, 0);
  assert.ok(count("low") < count("high") * 0.5, `${count("low")} vs ${count("high")}`);
  assert.deepEqual(
    compose(c, { lod: "low" }).layers.map((l) => l.id),
    compose(c).layers.map((l) => l.id),
  );
});

test("raster: masters resolve to a base layer and report every non-illustrated choice", async () => {
  const { composeRaster, masterLook, rasterFrame, RASTER_MASTERS, DEFAULTS } = await import("../src/avatar-engine/index.ts");
  for (const g of ["m", "f"] as const) {
    const look = masterLook({ ...DEFAULTS[g === "m" ? "f" : "m"], gender: g, beard: "none" }, DEFAULTS[g]);
    const r = composeRaster(look, DEFAULTS[g]);
    assert.equal(r.layers[0].id, "base");
    assert.equal(r.layers[0].src, RASTER_MASTERS[g].src);
    assert.deepEqual(r.missing, [], `${g}: master look must be fully illustrated`);
    const changed = composeRaster({ ...look, hair: g === "m" ? "buzz" : "bob", accessories: ["glasses", "watch"] }, DEFAULTS[g]);
    assert.deepEqual(
      changed.missing.map((x) => x.key),
      ["hair", "accessories"],
    );
    // framings stay inside the canvas horizontally and keep the 4:5 stage aspect
    for (const v of ["face", "bust"] as const) {
      const [x, y, w, h] = rasterFrame(v, g).split(" ").map(Number);
      assert.ok(x >= 0 && x + w <= 1024 && y >= 0, `${g}/${v} frame inside canvas`);
      assert.ok(Math.abs(w / h - 0.8) < 0.01);
    }
    const a = RASTER_MASTERS[g].anchors;
    assert.ok(a.top[1] < a.eyeL[1] && a.eyeL[1] < a.mouth[1] && a.mouth[1] < a.chin[1] && a.chin[1] < a.neck[1], "anchors ordered top→neck");
  }
});

test("raster: master files exist with the declared canvas size", async () => {
  const fs = await import("node:fs");
  const { RASTER_MASTERS } = await import("../src/avatar-engine/index.ts");
  for (const m of Object.values(RASTER_MASTERS)) {
    const buf = fs.readFileSync(new URL(`../public${m.src}`, import.meta.url));
    // VP8X header: canvas width-1 / height-1 as 24-bit LE at bytes 24..29
    assert.equal(buf.toString("ascii", 12, 16), "VP8X");
    const w = 1 + buf.readUIntLE(24, 3);
    const h = 1 + buf.readUIntLE(27, 3);
    assert.deepEqual([w, h], [m.canvas.w, m.canvas.h]);
  }
});

test("raster: a registered part adds its layer above the base, in LAYER_ORDER", async () => {
  const { composeRaster, masterLook, DEFAULTS, RASTER_PARTS } = await import("../src/avatar-engine/index.ts");
  const fs = await import("node:fs");
  for (const part of RASTER_PARTS) {
    assert.ok(fs.existsSync(new URL(`../public${part.src}`, import.meta.url)), part.src);
    const cfg = { ...masterLook(DEFAULTS[part.gender], DEFAULTS[part.gender]), [part.key]: part.value };
    const r = composeRaster(cfg, DEFAULTS[part.gender]);
    assert.deepEqual(r.missing, []);
    assert.deepEqual(r.layers.map((l) => l.id), ["base", part.layer]);
  }
  // parts combine: beard sits under the front hair
  const both = composeRaster({ ...masterLook(DEFAULTS.m, DEFAULTS.m), hair: "slick", beard: "short" }, DEFAULTS.m);
  assert.deepEqual(both.missing, []);
  assert.deepEqual(both.layers.map((l) => l.id), ["base", "beard", "hairFront"]);
  // all 8 hair × beard × top combinations resolve with nothing missing and in z-order
  for (const hair of ["crop", "slick"])
    for (const beard of ["stubble", "short"])
      for (const top of ["tee", "hoodie", "tank"]) {
        const r = composeRaster({ ...masterLook(DEFAULTS.m, DEFAULTS.m), hair, beard, top }, DEFAULTS.m);
        assert.deepEqual(r.missing, [], `${hair}/${beard}/${top}`);
        const expect = ["base", ...(top !== "tee" ? ["top"] : []), ...(beard === "short" ? ["beard"] : []), ...(hair === "slick" ? ["hairFront"] : [])];
        assert.deepEqual(r.layers.map((l) => l.id), expect);
        // a tank reveals the shoulders: the base is swapped for the master without its tee
        assert.equal(r.layers[0].src.endsWith(top === "tank" ? "bust_base_tank.webp" : "bust_base.webp"), true);
      }
});

test("raster pipeline: masters.json anchors = engine anchors, parts.json outputs = RASTER_PARTS files", async () => {
  const fs = await import("node:fs");
  const { RASTER_MASTERS, RASTER_PARTS } = await import("../src/avatar-engine/index.ts");
  const manifest = JSON.parse(fs.readFileSync(new URL("../scripts/avatar/masters.json", import.meta.url), "utf8"));
  const parts = JSON.parse(fs.readFileSync(new URL("../scripts/avatar/parts.json", import.meta.url), "utf8")) as { out: string; baseOut?: string; variant: string }[];
  for (const g of ["m", "f"] as const) {
    const bust = manifest[g].views.bust;
    assert.deepEqual(bust.anchors, RASTER_MASTERS[g].anchors, `${g} anchors drifted between pipeline and engine`);
    assert.equal(`public${RASTER_MASTERS[g].src}`, bust.base);
    assert.deepEqual(manifest[g].depicts, RASTER_MASTERS[g].depicts);
    for (const [view, v] of Object.entries(manifest[g].views) as [string, { master: string; base: string; anchors: unknown }][]) {
      assert.ok(fs.existsSync(new URL(`../${v.master}`, import.meta.url)), v.master);
      assert.deepEqual(RASTER_MASTERS[g].views[view as "bust" | "full"]?.anchors, v.anchors, `${g} ${view}`);
    }
  }
  const built = new Set(parts.flatMap((p) => [p.out, ...(p.baseOut ? [p.baseOut] : [])]));
  for (const p of RASTER_PARTS) {
    assert.ok(built.has(`public${p.src}`), `${p.src} has no source entry in parts.json`);
    if (p.base) assert.ok(built.has(`public${p.base}`), `${p.base} has no source entry in parts.json`);
  }
  for (const p of parts) assert.ok(fs.existsSync(new URL(`../${p.variant}`, import.meta.url)), p.variant);
});

test("raster: female tank swaps in the reduced female base; tee keeps the full master", async () => {
  const { composeRaster, masterLook, DEFAULTS } = await import("../src/avatar-engine/index.ts");
  for (const top of ["tee", "tank"]) {
    const r = composeRaster({ ...masterLook(DEFAULTS.f, DEFAULTS.f), top }, DEFAULTS.f);
    assert.deepEqual(r.missing, [], top);
    assert.deepEqual(r.layers.map((l) => l.id), top === "tank" ? ["base", "top"] : ["base"]);
    assert.equal(r.layers[0].src, top === "tank" ? "/avatar/raster/f/bust_base_tank.webp" : "/avatar/raster/f/bust_base.webp");
    if (top === "tank") assert.equal(r.layers[1].src, "/avatar/raster/f/top_tank.webp");
  }
});

test("raster loading plan: on-screen layers first, browsed category prefetched, nothing preloaded wholesale", async () => {
  const { rasterPlan, rasterOptionSources, rasterSources, masterLook, DEFAULTS, RASTER_DECODED_BYTES } = await import("../src/avatar-engine/index.ts");
  const look = masterLook(DEFAULTS.m, DEFAULTS.m);
  // not browsing an illustrated category: only what is on screen
  assert.deepEqual(rasterPlan(look, DEFAULTS.m), { now: ["/avatar/raster/m/bust_base.webp"], soon: [] });
  assert.deepEqual(rasterPlan(look, DEFAULTS.m, "build").soon, []);
  // browsing tops: the two illustrated tops (and the tank's base), never the hair/beard parts
  const tops = rasterPlan(look, DEFAULTS.m, "top");
  assert.deepEqual(tops.soon.sort(), ["/avatar/raster/m/bust_base_tank.webp", "/avatar/raster/m/top_hoodie.webp", "/avatar/raster/m/top_tank.webp"]);
  // what is already on screen is not prefetched again
  const onTank = rasterPlan({ ...look, top: "tank" }, DEFAULTS.m, "top");
  assert.deepEqual(onTank.now, ["/avatar/raster/m/bust_base_tank.webp", "/avatar/raster/m/top_tank.webp"]);
  assert.deepEqual(onTank.soon, ["/avatar/raster/m/top_hoodie.webp"]);
  assert.ok(tops.soon.length < rasterSources("m").length);
  // per-option sources (decoded on tile intent)
  assert.deepEqual(rasterOptionSources("f", "top", "tank"), ["/avatar/raster/f/top_tank.webp", "/avatar/raster/f/bust_base_tank.webp"]);
  assert.deepEqual(rasterOptionSources("f", "top", "hoodie"), []);
  assert.equal(RASTER_DECODED_BYTES, 1024 * 1536 * 4);
});

/** Pixel size of a WebP file from its header (lossy VP8, lossless VP8L or extended VP8X). */
async function webpSize(p: string): Promise<number[]> {
  const fs = await import("node:fs");
  const b = fs.readFileSync(new URL(`../public${p}`, import.meta.url));
  assert.equal(b.toString("ascii", 0, 4) + b.toString("ascii", 8, 12), "RIFFWEBP", p);
  const fmt = b.toString("ascii", 12, 16);
  // VP8X: canvas width/height − 1, 24-bit little-endian at bytes 24 and 27
  if (fmt === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  // VP8L: signature 0x2f at byte 20, then width − 1 and height − 1 on 14 bits each
  if (fmt === "VP8L") {
    assert.equal(b[20], 0x2f, p);
    const bits = b.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
  }
  // VP8 (lossy, no alpha): 14-bit width/height after the key-frame start code
  assert.equal(fmt, "VP8 ", p);
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

test("raster manifest: every part and thumbnail file exists, md tier has the declared size", async () => {
  const fs = await import("node:fs");
  const { RASTER_PARTS, RASTER_MASTERS, rasterTier } = await import("../src/avatar-engine/index.ts");
  const { RASTER_MANIFEST } = await import("../src/avatar-engine/raster-manifest.ts");
  // masters: full canvas at both tiers
  for (const m of Object.values(RASTER_MASTERS)) {
    assert.deepEqual(await webpSize(m.src), RASTER_MANIFEST.tiers.full, m.src);
    assert.deepEqual(await webpSize(rasterTier(m.src, "md")), RASTER_MANIFEST.tiers.md, rasterTier(m.src, "md"));
  }
  // parts and reduced bases: cropped to their box (full tier) and to box × 0.75 (md tier)
  const scale = RASTER_MANIFEST.tiers.md[0] / RASTER_MANIFEST.tiers.full[0];
  for (const p of RASTER_PARTS)
    for (const [src, box] of p.base && p.baseBox ? [[p.src, p.box] as const, [p.base, p.baseBox] as const] : [[p.src, p.box] as const]) {
      assert.deepEqual(await webpSize(src), [box[2], box[3]], src);
      assert.deepEqual(await webpSize(rasterTier(src, "md")), [box[2] * scale, box[3] * scale], rasterTier(src, "md"));
    }
  for (const g of ["m", "f"] as const)
    for (const [k, t] of Object.entries(RASTER_MANIFEST.thumbs[g])) {
      assert.ok(fs.existsSync(new URL(`../public${t.src}`, import.meta.url)), `${g} ${k}`);
      assert.match(t.color, /^#[0-9a-f]{6}$/);
    }
  // every part has a thumbnail, and so does every slot the master depicts
  for (const p of RASTER_PARTS) assert.ok(RASTER_MANIFEST.thumbs[p.gender][`${p.key}:${p.value}`], `${p.gender} ${p.key}:${p.value}`);
});

test("raster crop boxes: aligned for an exact md crop, inside the canvas, used by composeRaster", async () => {
  const { RASTER_PARTS, RASTER_MASTERS, RASTER_DECODED_BYTES, composeRaster, masterLook, rasterBox, rasterDecodedBytes, rasterTier, DEFAULTS } = await import("../src/avatar-engine/index.ts");
  const { RASTER_MANIFEST } = await import("../src/avatar-engine/raster-manifest.ts");
  const [W, H] = RASTER_MANIFEST.tiers.full;
  const scale = RASTER_MANIFEST.tiers.md[0] / W;
  assert.equal(RASTER_MANIFEST.tiers.md[1] / H, scale);
  for (const p of RASTER_MANIFEST.parts) {
    assert.ok(p.box, `${p.src} has a box`);
    assert.equal(!!p.base, !!p.baseBox, `${p.src}: base and baseBox go together`);
    for (const box of p.baseBox ? [p.box, p.baseBox] : [p.box]) {
      const [x, y, w, h] = box;
      assert.equal(box.length, 4);
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= W && y + h <= H, `${p.src} box ${box} inside the canvas`);
      // multiples of 4 canvas px: × 0.75 lands on whole md pixels, so the md crop is the same box exactly
      for (const v of box) {
        assert.equal(v % 4, 0, `${p.src} box ${box}`);
        assert.ok(Number.isInteger(v * scale));
      }
    }
  }
  // every layer composeRaster returns sits at its file's box, at both tiers (geometry never depends on the tier)
  for (const p of RASTER_PARTS) {
    const r = composeRaster({ ...masterLook(DEFAULTS[p.gender], DEFAULTS[p.gender]), [p.key]: p.value }, DEFAULTS[p.gender]);
    const top = r.layers.find((l) => l.id === p.layer);
    assert.deepEqual(top && [top.x, top.y, top.w, top.h], p.box, p.src);
    const base = r.layers[0];
    assert.deepEqual([base.x, base.y, base.w, base.h], p.baseBox ?? [0, 0, W, H], base.src);
    for (const l of r.layers) {
      assert.deepEqual(rasterBox(l.src), [l.x, l.y, l.w, l.h]);
      assert.deepEqual(rasterBox(rasterTier(l.src, "md")), [l.x, l.y, l.w, l.h]);
      assert.equal(rasterDecodedBytes(l), l.w * l.h * 4);
      assert.equal(rasterDecodedBytes(rasterTier(l.src, "md")), l.w * scale * l.h * scale * 4);
    }
  }
  // the masters stay full canvas: the worst case, still exported for budgets
  for (const m of Object.values(RASTER_MASTERS)) {
    assert.equal(rasterDecodedBytes(m.src), RASTER_DECODED_BYTES);
    assert.equal(rasterDecodedBytes(rasterTier(m.src, "md")), 768 * 1152 * 4);
  }
  assert.equal(rasterDecodedBytes("/avatar/raster/m/unknown.webp"), RASTER_DECODED_BYTES);
  // a cropped part costs less than a full canvas
  for (const p of RASTER_PARTS) assert.ok(rasterDecodedBytes(p.src) < RASTER_DECODED_BYTES, p.src);
});

test("raster manifest: options named by masters and parts are real catalogue ids", async () => {
  const { RASTER_PARTS, RASTER_MASTERS, DEFAULTS, sanitize } = await import("../src/avatar-engine/index.ts");
  for (const g of ["m", "f"] as const) {
    for (const [k, v] of Object.entries(RASTER_MASTERS[g].depicts)) {
      if (v === "none" && k === "beard" && g === "f") continue;
      const { config, warnings } = sanitize({ ...DEFAULTS[g], [k]: v });
      assert.equal(config[k as keyof typeof config], v, `${g} master ${k}:${v}`);
      assert.deepEqual(warnings, []);
    }
  }
  for (const p of RASTER_PARTS) {
    const { config } = sanitize({ ...DEFAULTS[p.gender], [p.key]: p.value });
    assert.equal(config[p.key], p.value, `${p.gender} ${p.key}:${p.value}`);
  }
});

test("raster QA: male parts accepted, female sports bra flagged for correction", async () => {
  const { RASTER_PARTS } = await import("../src/avatar-engine/index.ts");
  const st = Object.fromEntries(RASTER_PARTS.map((p) => [`${p.gender}:${p.key}:${p.value}`, p.qa]));
  for (const k of ["m:hair:slick", "m:beard:short", "m:top:hoodie", "m:top:tank"]) assert.equal(st[k].status, "ok", k);
  assert.equal(st["f:top:tank"].status, "needs-fix");
  assert.match(st["f:top:tank"].failures.join(), /straightEdge/);
});

test("public studio: only the master look and QA-accepted parts are offered", async () => {
  const { publicOptions, publicLook, randomPublic, masterLook, isPublicOption, DEFAULTS } = await import("../src/avatar-engine/index.ts");
  assert.deepEqual(publicOptions("m", "top"), ["tee", "hoodie", "tank"]);
  assert.deepEqual(publicOptions("m", "hair"), ["crop", "slick"]);
  assert.deepEqual(publicOptions("m", "beard"), ["stubble", "short"]);
  // female: the sports bra failed QA → only the master's own tee, nothing to choose
  assert.deepEqual(publicOptions("f", "top"), ["tee"]);
  assert.equal(isPublicOption("f", "top", "tank"), false);
  assert.deepEqual(publicOptions("m", "eyes"), []);
  // a vector-only choice never reaches the illustrated stage in public mode
  const look = publicLook({ ...DEFAULTS.m, hair: "slick", top: "hoodie", eyes: DEFAULTS.m.eyes, skin: "#000000" }, DEFAULTS.m);
  assert.equal(look.hair, "slick");
  assert.equal(look.top, "hoodie");
  assert.deepEqual(publicLook({ ...DEFAULTS.f, top: "tank" }, DEFAULTS.f), masterLook(DEFAULTS.f, DEFAULTS.f));
  let s = 1;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 50; i++) {
    const r = randomPublic(DEFAULTS.m, DEFAULTS.m, rand);
    for (const k of ["hair", "beard", "top"] as const) assert.ok(isPublicOption("m", k, r[k] as string), `${k}:${r[k]}`);
  }
});

test("resolution tiers: md for small or 1x stages, full for DPR-3 phones", async () => {
  const { chooseTier, rasterTier } = await import("../src/avatar-engine/index.ts");
  assert.equal(rasterTier("/avatar/raster/m/top_tank.webp", "md"), "/avatar/raster/m/md/top_tank.webp");
  assert.equal(rasterTier("/avatar/raster/m/top_tank.webp", "full"), "/avatar/raster/m/top_tank.webp");
  assert.equal(chooseTier(360 * 3, 1024), "full"); // iPhone, full canvas width framed
  assert.equal(chooseTier(420, 1024), "md"); // 1x desktop column
  assert.equal(chooseTier(390 * 2, 1024), "md"); // DPR 2 small phone: 780 ≤ 768 × 1.1
  assert.equal(chooseTier(420, 500), "full"); // zoomed on the face: more image pixels per screen pixel
});

test("labels: the female tank is called Sports bra, the male one Training tank", async () => {
  const { optLabel, TOPS } = await import("../src/avatar-engine/catalog.ts");
  const tank = TOPS.find((o) => o.id === "tank");
  assert.ok(tank);
  assert.equal(optLabel(tank, "f"), "Sports bra");
  assert.equal(optLabel(tank, "m"), "Training tank");
});
