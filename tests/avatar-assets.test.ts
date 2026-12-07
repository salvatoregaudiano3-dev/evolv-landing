/**
 * Asset schema, compat rules, versioning keys, loading plan and combination coverage of the raster engine.
 * Synthetic catalogues are built in memory from the real manifest; nothing is read or written on disk.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const E = await import("../src/avatar-engine/index.ts");
const R = await import("../src/avatar-engine/raster.ts");
const S = await import("../src/avatar-engine/asset-schema.ts");
const C = await import("../src/avatar-engine/compat.ts");
const L = await import("../src/avatar-engine/loading.ts");
const { LAYER_ORDER } = await import("../src/avatar-engine/compose.ts");
type Manifest = import("../src/avatar-engine/raster.ts").RasterManifest;
type Config = import("../src/avatar-engine/config.ts").AvatarConfig;
type Gender = "m" | "f";

/** z order used before the extended RASTER_LAYER_ORDER (base under everything, eyesClosed at the lids). */
const oldZ = (id: string) => (id === "base" ? -1 : id === "eyesClosed" ? LAYER_ORDER.indexOf("lidR") + 0.5 : (LAYER_ORDER as readonly string[]).indexOf(id));

test("layer order: full-figure order contains the vector order; existing raster layers keep their relative order", () => {
  const order = S.RASTER_LAYER_ORDER as readonly string[];
  const positions = LAYER_ORDER.map((id) => order.indexOf(id));
  assert.ok(positions.every((p) => p >= 0), "every vector layer has a raster z");
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), "vector order is a subsequence");
  assert.equal(new Set(order).size, order.length);
  const used = ["base", "top", "eyesClosed", "beard", "hairFront"] as const;
  for (let i = 0; i < used.length - 1; i++) assert.ok(R.rasterLayerZ(used[i]) < R.rasterLayerZ(used[i + 1]), `${used[i]} < ${used[i + 1]}`);
  // full figure
  for (const [a, b] of [["accBack", "base"], ["hairBack", "base"], ["topTucked", "bottom"], ["shoes", "bottom"], ["bottom", "top"], ["hairFront", "headAcc"], ["headAcc", "accFront"]] as const)
    assert.ok(R.rasterLayerZ(a) < R.rasterLayerZ(b), `${a} < ${b}`);
  for (const s of S.ASSET_SLOTS) assert.ok(order.includes(s.layer), s.id);
});

/** Every option of a public key that has real art (master look or part, any QA status). */
function illustrated(g: Gender, key: "hair" | "beard" | "top"): string[] {
  const own = E.RASTER_MASTERS[g].depicts[key] as string;
  return [...new Set([own, ...E.RASTER_PARTS.filter((p) => p.gender === g && p.key === key).map((p) => p.value)])];
}

test("combinations (exhaustive, available parts): identical layer stack to the previous z order, hashed files, nothing missing", () => {
  const ACC: string[][] = [[], ["chain"], ["earrings"], ["glasses"], ["chain", "earrings"]];
  let n = 0;
  for (const g of ["m", "f"] as const) {
    const look = E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]);
    for (const hair of illustrated(g, "hair"))
      for (const beard of illustrated(g, "beard"))
        for (const top of illustrated(g, "top"))
          for (const accessories of ACC) {
            const c: Config = { ...look, hair, beard, top, accessories };
            const r = E.composeRaster(c, E.DEFAULTS[g]);
            n++;
            const z = r.layers.map((l) => oldZ(l.id));
            assert.deepEqual(z, [...z].sort((a, b) => a - b), `${g} ${hair}/${beard}/${top}: same order as before`);
            assert.equal(r.layers[0].id, "base");
            assert.deepEqual(r.repairs, []);
            assert.ok(!r.missing.some((m) => ["hair", "beard", "top"].includes(m.key)), JSON.stringify(r.missing));
            for (const l of r.layers) {
              assert.match(E.rasterFileHash(l.src) ?? "", /^[0-9a-f]{12}$/, l.src);
              assert.match(E.rasterFileHash(R.rasterTier(l.src, "md")) ?? "", /^[0-9a-f]{12}$/, l.src);
            }
          }
  }
  console.log(`# exhaustive combinations of available raster parts: ${n}`);
  assert.equal(n, (2 * 2 * 3 + 1 * 1 * 2) * ACC.length);
});

test("golden stacks of the 5 real parts (rendering unchanged)", () => {
  const m = E.masterLook(E.DEFAULTS.m, E.DEFAULTS.m);
  const src = (c: Config) => E.composeRaster(c, E.DEFAULTS.m).layers.map((l) => `${l.id}:${l.src}:${l.x},${l.y},${l.w},${l.h}`);
  assert.deepEqual(src({ ...m, hair: "slick", beard: "short", top: "tank" }), [
    "base:/avatar/raster/m/bust_base_tank.webp:" + E.RASTER_PARTS.find((p) => p.value === "tank" && p.gender === "m")!.baseBox!.join(","),
    "top:/avatar/raster/m/top_tank.webp:" + E.RASTER_PARTS.find((p) => p.value === "tank" && p.gender === "m")!.box.join(","),
    "beard:/avatar/raster/m/beard_short.webp:" + E.RASTER_PARTS.find((p) => p.key === "beard")!.box.join(","),
    "hairFront:/avatar/raster/m/hair_slick.webp:" + E.RASTER_PARTS.find((p) => p.key === "hair")!.box.join(","),
  ]);
  assert.deepEqual(src(m), ["base:/avatar/raster/m/bust_base.webp:0,0,1024,1536"]);
  const f = E.masterLook(E.DEFAULTS.f, E.DEFAULTS.f);
  assert.deepEqual(E.composeRaster({ ...f, top: "tank" }, E.DEFAULTS.f).layers.map((l) => l.id), ["base", "top"]);
});

test("versioning: content hashes, asset version and opaque cache keys", () => {
  const files = E.RASTER_MANIFEST.files!;
  assert.match(E.RASTER_MANIFEST.assetVersion ?? "", /^[0-9a-f]{12}$/);
  assert.equal(R.RASTER_ASSET_VERSION, E.RASTER_MANIFEST.assetVersion);
  for (const g of ["m", "f"] as const) for (const u of E.rasterSources(g)) assert.ok(files[u] && files[R.rasterTier(u, "md")], u);
  for (const t of Object.values(E.RASTER_MANIFEST.thumbs).flatMap((x) => Object.values(x))) assert.ok(files[t.src], t.src);
  const u = "/avatar/raster/m/hair_slick.webp";
  assert.equal(E.rasterAssetKey(u), `r1:${files[u]}`);
  assert.equal(E.rasterVersionedUrl(u), `${u}?v=${files[u]}`);
  assert.notEqual(E.rasterAssetKey(u), E.rasterAssetKey(R.rasterTier(u, "md")));
  // unknown file: keyed by the asset version, URL unchanged
  assert.equal(E.rasterVersionedUrl("/x.webp"), "/x.webp");
  assert.ok(E.rasterAssetKey("/x.webp").includes(E.RASTER_MANIFEST.assetVersion!));
  // a changed byte = a new key; an older manifest without hashes still yields keys
  const m2 = structuredClone(E.RASTER_MANIFEST) as Manifest;
  m2.files![u] = "000000000000";
  assert.notEqual(R.createRasterEngine(m2).rasterAssetKey(u), E.rasterAssetKey(u));
  const old = structuredClone(E.RASTER_MANIFEST) as Manifest;
  delete old.files;
  delete old.assetVersion;
  assert.equal(R.createRasterEngine(old).rasterAssetKey(u), `r1:v${old.version}:${u}`);
});

test("compat: occlusions, repairs (idempotent), tucked variant, total on garbage input", () => {
  const m = { ...E.DEFAULTS.m };
  const hood = C.checkCompat({ ...m, top: "hoodie", hair: "long", accessories: ["chain", "watch"] }, "full");
  assert.deepEqual(hood.hiddenLayers, ["hairBack"]);
  assert.deepEqual(hood.hiddenAccessories.sort(), ["chain", "watch"]);
  assert.deepEqual(C.checkCompat({ ...m, top: "hoodie", accessories: ["watch"] }, "bust").hiddenAccessories, []);
  const cap = C.checkCompat({ ...m, hair: "bun", accessories: ["cap", "glasses"] });
  assert.deepEqual(cap.repairs, [{ rule: "cap-vs-bun", key: "accessories", from: "cap", to: "" }]);
  assert.deepEqual(cap.config.accessories, ["glasses"]);
  assert.deepEqual(C.checkCompat(cap.config).repairs, []);
  assert.deepEqual(C.checkCompat({ ...m, hair: "crop", accessories: ["cap"] }).hiddenLayers, ["hairFront"]);
  assert.deepEqual(C.checkCompat({ ...m, top: "tee", bottom: "leggings" }, "full").variants, { top: "tucked" });
  assert.deepEqual(C.checkCompat({ ...m, top: "tee", bottom: "leggings" }, "bust").variants, {});
  for (const junk of [{}, null, { accessories: "x" }, { top: 3, accessories: [1] }]) assert.doesNotThrow(() => C.checkCompat(junk as unknown as Config));
  // custom exclusion with `set` reaches a fixed point
  const rules = [{ id: "x", kind: "exclude", when: { top: "tank" }, fix: { set: { top: "tee" } }, why: "" }] as import("../src/avatar-engine/compat.ts").CompatRule[];
  const r = C.checkCompat({ ...m, top: "tank" }, "bust", rules);
  assert.equal(r.config.top, "tee");
  assert.deepEqual(C.checkCompat(r.config, "bust", rules).repairs, []);
});

test("compat: asset rules hold on the real manifest; rule ids are catalogue or planned ids; masters need no repair", () => {
  assert.deepEqual(C.assetViolations(E.RASTER_MANIFEST.parts), []);
  assert.deepEqual(C.assetViolations([{ gender: "m", key: "top", value: "tank", view: "bust" }]), ["tank-requires-base: m bust top:tank has no reduced base"]);
  assert.deepEqual(C.assetViolations([{ gender: "m", key: "bottom", value: "shorts", view: "full" }]), ["garments-per-build: m full bottom:shorts has no build"]);
  const ids = S.catalogueOptionIds();
  for (const [k, vals] of Object.entries(C.ruleValues()))
    for (const v of vals) assert.ok([...(ids.m[k as keyof Config] ?? []), ...(ids.f[k as keyof Config] ?? []), ...(S.PLANNED_IDS[k as keyof Config] ?? [])].includes(v), `${k}:${v}`);
  for (const g of ["m", "f"] as const) assert.deepEqual(C.checkCompat({ ...E.DEFAULTS[g], ...E.RASTER_MASTERS[g].depicts } as Config).repairs, []);
});

test("compose: occlusion and build-specific / tucked garments on a synthetic full-body catalogue", () => {
  const m = structuredClone(E.RASTER_MANIFEST) as Manifest;
  const a = Object.fromEntries(Object.entries(m.masters.m.views.bust.anchors).map(([k, [x, y]]) => [k, [x, Math.round(y / 3)]]));
  Object.assign(a, { shoulderL: [380, 360], shoulderR: [640, 360], waist: [512, 900], wristL: [330, 980], wristR: [690, 980], kneeL: [470, 1500], kneeR: [550, 1500], ankleL: [470, 1900], ankleR: [550, 1900], ground: [512, 1990] });
  m.masters.m.views.full = { src: "/avatar/raster/m/full_base.webp", canvas: [1024, 2048], anchors: a };
  const part = (key: string, value: string, layer: string, build?: string) => ({ gender: "m", key, value, view: "full", ...(build ? { build } : {}), layer, src: `/avatar/raster/m/full_${key}_${value}${build ? `_${build}` : ""}.webp`, box: [200, 400, 600, 800], qa: { status: "ok", failures: [] } });
  m.parts.push(part("top", "tee", "top", "athletic"), part("top", "tee", "top", "slim"), part("top", "tee~tucked", "topTucked", "athletic"), part("bottom", "leggings", "bottom", "athletic"), part("hair", "long", "hairBack"), part("accessories", "watch", "bodyAcc"));
  const eng = R.createRasterEngine(m);
  const look: Config = { ...E.DEFAULTS.m, build: "athletic", hair: "crop", top: "tee", bottom: "joggers", accessories: [] };
  const srcs = (c: Config) => eng.composeRaster(c, E.DEFAULTS.m, "full").layers.map((l) => l.src);
  assert.ok(srcs({ ...look, build: "slim" }).includes("/avatar/raster/m/full_top_tee_slim.webp"));
  assert.ok(srcs(look).includes("/avatar/raster/m/full_top_tee_athletic.webp"));
  const tucked = eng.composeRaster({ ...look, bottom: "leggings" }, E.DEFAULTS.m, "full");
  assert.deepEqual(tucked.layers.map((l) => l.id), ["base", "topTucked", "bottom"]);
  // drawn for other builds only → reported missing for this body, never drawn from another silhouette
  const musc = eng.composeRaster({ ...look, build: "muscular", bottom: "leggings" }, E.DEFAULTS.m, "full");
  assert.ok(musc.missing.some((x) => x.key === "bottom") && !musc.layers.some((l) => l.id === "bottom"));
  // a build with no tucked art falls back to its untucked top
  assert.ok(srcs({ ...look, build: "slim", bottom: "leggings" }).includes("/avatar/raster/m/full_top_tee_slim.webp"));
  // occlusion: hoodie hides the long hair's back layer (hoodie unillustrated here → reported missing, hair not drawn)
  const hood = eng.composeRaster({ ...look, hair: "long", top: "hoodie" }, E.DEFAULTS.m, "full");
  assert.ok(!hood.layers.some((l) => l.id === "hairBack"));
  assert.deepEqual(hood.hidden.layers, ["hairBack"]);
  assert.ok(eng.composeRaster({ ...look, hair: "long" }, E.DEFAULTS.m, "full").layers.some((l) => l.id === "hairBack"));
  // the long-sleeve watch is hidden, not missing
  const w = eng.composeRaster({ ...look, top: "longsleeve", accessories: ["watch"] }, E.DEFAULTS.m, "full");
  assert.ok(!w.layers.some((l) => l.id === "bodyAcc") && !w.missing.some((x) => x.value === "watch"));
  assert.ok(eng.composeRaster({ ...look, accessories: ["watch"] }, E.DEFAULTS.m, "full").layers.some((l) => l.id === "bodyAcc"));
});

/** Greedy pairwise (all-pairs) covering array over named parameters; deterministic. */
function pairwise(params: [string, unknown[]][]): Record<string, unknown>[] {
  const uncovered = new Set<string>();
  const key = (i: number, a: number, j: number, b: number) => `${i}:${a}|${j}:${b}`;
  for (let i = 0; i < params.length; i++) for (let j = i + 1; j < params.length; j++) for (let a = 0; a < params[i][1].length; a++) for (let b = 0; b < params[j][1].length; b++) uncovered.add(key(i, a, j, b));
  const rows: number[][] = [];
  while (uncovered.size) {
    const [first] = uncovered;
    const [pi, pj] = first.split("|").map((s) => s.split(":").map(Number));
    const row = params.map(() => -1);
    row[pi[0]] = pi[1];
    row[pj[0]] = pj[1];
    for (let i = 0; i < params.length; i++) {
      if (row[i] >= 0) continue;
      let best = 0;
      let bestGain = -1;
      for (let a = 0; a < params[i][1].length; a++) {
        let gain = 0;
        for (let j = 0; j < params.length; j++) if (row[j] >= 0) gain += uncovered.has(i < j ? key(i, a, j, row[j]) : key(j, row[j], i, a)) ? 1 : 0;
        if (gain > bestGain) [best, bestGain] = [a, gain];
      }
      row[i] = best;
    }
    for (let i = 0; i < params.length; i++) for (let j = i + 1; j < params.length; j++) uncovered.delete(key(i, row[i], j, row[j]));
    rows.push(row);
  }
  return rows.map((r) => Object.fromEntries(params.map(([n, v], i) => [n, v[r[i]]])));
}

test("combinations (pairwise, declared roadmap catalogue): every pair covered, compat total and idempotent, compose never throws", () => {
  const ids = S.catalogueOptionIds();
  let rows = 0;
  let pairs = 0;
  let missing = 0;
  let repaired = 0;
  for (const g of ["m", "f"] as const) {
    const o = ids[g];
    const params: [string, unknown[]][] = [
      ["skin", S.swatches("skin")],
      ["hairColor", S.swatches("hairColor")],
      ["eyeColor", S.swatches("eyeColor")],
      ["topColor", S.swatches("topColor")],
      ...(["build", "face", "ears", "eyes", "brows", "nose", "lips", "hair", "beard", "top", "bottom", "shoes", "expression"] as const).map((k) => [k, o[k]!] as [string, unknown[]]),
      ["accessories", [[], ...[...o.accessories!, ...S.PLANNED_IDS.accessories!].map((a) => [a]), ["chain", "earrings"]]],
    ];
    const list = pairwise(params);
    for (let i = 0; i < params.length; i++) for (let j = i + 1; j < params.length; j++) pairs += params[i][1].length * params[j][1].length;
    for (const row of list) {
      const c = { ...E.DEFAULTS[g], ...row } as Config;
      rows++;
      for (const view of ["bust", "full"] as const) {
        const r = C.checkCompat(c, view);
        assert.deepEqual(C.checkCompat(r.config, view).repairs, [], "idempotent");
        if (r.repairs.length) repaired++;
      }
      const res = E.composeRaster(c, E.DEFAULTS[g]);
      assert.equal(res.layers[0].id, "base");
      missing += res.missing.length;
    }
  }
  console.log(`# pairwise roadmap combinations: ${rows} configs cover ${pairs} value pairs (exhaustive would be astronomically larger); ${repaired} needed a compat repair; ${missing} missing illustrations reported (bust)`);
  assert.ok(rows > 0 && rows < 2000);
});

test("colour policy: skin per render, dark hair tints near a rendered colour, light hair needs renders", () => {
  assert.deepEqual(S.colourPlan("skin", "#D3A07C", ["#C99270"]), { use: "missing" });
  assert.deepEqual(S.colourPlan("skin", "#C99270", ["#C99270"]), { use: "render", from: "#C99270" });
  const near = S.colourPlan("hairColor", "#3D2A1E", ["#2E2019"]);
  assert.equal(near.use, "tint");
  assert.deepEqual(S.colourPlan("hairColor", "#DCCFB8", ["#2E2019", "#3D2A1E"]), { use: "missing" });
  assert.equal(S.rendersNeeded("skin").length, 15);
  const hair = S.rendersNeeded("hairColor");
  assert.ok(hair.length < 15 && hair.length >= 11, `hair renders ${hair.length}`);
  for (const h of S.swatches("hairColor")) assert.notEqual(S.colourPlan("hairColor", h, hair).use, "missing", h);
  assert.ok(Math.abs(S.deltaE76("#2E2019", "#3D2A1E") - 6.7) < 0.1, "same CIELAB as tint_study.py");
});

test("loading plan: priority order, tiers, de-duplication", () => {
  const toMd = (u: string) => R.rasterTier(u, "md");
  const bytes = (u: string) => (u.includes("/thumb/") ? 288 * 288 * 4 : E.rasterDecodedBytes(u));
  const r = E.composeRaster({ ...E.DEFAULTS.m, hair: "slick", beard: "short", top: "tank" }, E.DEFAULTS.m);
  const current = r.layers.map((l) => l.src);
  const thumbs = Object.values(E.RASTER_MANIFEST.thumbs.m).map((t) => t.src);
  const neighbours = [E.rasterOptionSources("m", "top", "hoodie"), E.rasterOptionSources("m", "top", "tank")];
  const plan = L.planLoading({ current, tier: "full", visibleThumbs: thumbs, neighbours, toMd, decodedBytes: bytes });
  assert.deepEqual([...new Set(plan.map((p) => p.phase))], ["current", "currentMd", "thumbs", "neighbours"]);
  assert.deepEqual(plan.filter((p) => p.phase === "current").map((p) => p.url), current);
  assert.ok(plan.filter((p) => p.phase === "currentMd").every((p) => !p.decode && p.url.includes("/md/")));
  assert.deepEqual(plan.filter((p) => p.phase === "neighbours").map((p) => p.url), ["/avatar/raster/m/md/top_hoodie.webp"], "tank already loaded via current md");
  assert.equal(new Set(plan.map((p) => p.url)).size, plan.length);
  plan.forEach((p, i) => assert.equal(p.rank, i));
  const decoded = plan.filter((p) => p.decode).reduce((s, p) => s + p.decodedBytes, 0);
  assert.ok(decoded <= S.LOOK_DECODED_BUDGET.bust.full + thumbs.length * 288 * 288 * 4);
  // progressive: md first and decoded; md tier stage: no duplicate md phase; cached URLs skipped
  const prog = L.planLoading({ current, tier: "full", progressive: true, toMd, decodedBytes: bytes });
  assert.equal(prog[0].phase, "currentMd");
  assert.ok(prog[0].decode);
  const md = L.planLoading({ current, tier: "md", toMd, decodedBytes: bytes });
  assert.ok(md.every((p) => p.phase === "current" && p.url.includes("/md/")));
  assert.equal(L.planLoading({ current, tier: "md", toMd, decodedBytes: bytes, have: new Set(current.map(toMd)) }).length, 0);
});

test("loading eviction: decoded-byte budget, class then LRU order, on-screen protected", () => {
  const e = (url: string, phase: import("../src/avatar-engine/loading.ts").LoadPhase, lastUsed: number, mb = 4) => ({ url, phase, lastUsed, decodedBytes: mb * 1_000_000 });
  const cache = [e("cur1", "current", 1, 6), e("cur2", "current", 2, 6), e("thumbA", "thumbs", 1, 0.3), e("thumbB", "thumbs", 5, 0.3), e("n1", "neighbours", 9), e("n2", "neighbours", 3), e("md1", "currentMd", 1, 3)];
  const onScreen = new Set(["cur1", "cur2", "thumbB"]);
  assert.deepEqual(L.evictionPlan(cache, 100_000_000, onScreen).evict, []);
  const p = L.evictionPlan(cache, 15_000_000, onScreen);
  assert.deepEqual(p.evict, ["n2", "n1", "thumbA", "md1"].slice(0, p.evict.length));
  assert.ok(p.total <= 15_000_000);
  const tight = L.evictionPlan(cache, 5_000_000, onScreen);
  assert.ok(!tight.evict.some((u) => onScreen.has(u)));
  assert.equal(tight.overBudget, 12_300_000 - 5_000_000);
});
