/**
 * Engine additions for the V7.1 assets (EXPERIMENTAL branch, AVATAR_V71_ENGINE_TEST.md): both optional and backwards
 * compatible.
 *   1. `masters[g].heads[k].depicts`: what the head layer itself shows (V7.1: the master head with its own hair and
 *      stubble); such an option needs no part and is not reported missing.
 *   2. colour variants of hair-coloured head parts, value `${style}~${colourId}` (pre-baked recolours): drawn when the
 *      config's hair colour has one; the hair colour counts as shown only if every hair-coloured layer is recoloured.
 * Every manifest here is SYNTHETIC test data (paths under /avatar/raster/synthetic-v71/, no file behind them).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, HAIR_COLORS, RASTER_MANIFEST, createRasterEngine, publicOptions, type AvatarConfig, type RasterManifest } from "../src/avatar-engine/index.ts";

const SYN = "/avatar/raster/synthetic-v71";
const ok = { status: "ok", failures: [] as string[] };
const hex = (id: string) => HAIR_COLORS.find((c) => c.id === id)!.hex;

function manifest(depicts?: Record<string, string>): RasterManifest {
  const m = structuredClone(RASTER_MANIFEST) as RasterManifest;
  const M = m.masters.m;
  M.heads = { "p01~warm": { src: `${SYN}/head.webp`, box: [340, 100, 360, 640], preset: "p01", tone: "warm", status: "ok", anchors: M.views.bust.anchors, ...(depicts ? { depicts } : {}) } };
  M.views.bust.bodies = { "medium~warm": { build: "medium", tone: "warm", src: `${SYN}/body.webp`, box: [0, 560, 1024, 976], head: [1, 0, 0, 1, 0, 0], anchors: {}, status: "ok", depicts: { top: "tee" } } };
  const hp = (key: string, value: string, layer: string) => ({ gender: "m", key, value, view: "bust", layer, src: `${SYN}/${key}_${value}.webp`, box: [300, 120, 400, 400], qa: ok });
  m.parts = [hp("hair", "slick", "hairFront"), hp("hair", "slick~jet", "hairFront"), hp("hair", "slick~ash", "hairFront"), hp("beard", "short", "beard"), hp("beard", "short~jet", "beard")];
  return m;
}
const look = (p: Partial<AvatarConfig>): AvatarConfig => ({ ...DEFAULTS.m, build: "medium", accessories: [], ...p }) as AvatarConfig;
const compose = (m: RasterManifest, p: Partial<AvatarConfig>) => createRasterEngine(m).composeRaster(look(p), DEFAULTS.m, "bust");
const missing = (r: ReturnType<typeof compose>) => r.missing.map((x) => `${x.key}:${x.value}`);
const srcs = (r: ReturnType<typeof compose>) => r.layers.map((l) => l.src.replace(`${SYN}/`, ""));

test("V7.1 head depicts: the master head's own hair and stubble need no part; absent depicts = V5 behaviour", () => {
  const withDepicts = compose(manifest({ hair: "crop", beard: "stubble" }), {});
  assert.equal(withDepicts.v5?.active, true);
  assert.deepEqual(missing(withDepicts), []);
  assert.deepEqual(srcs(withDepicts), ["body.webp", "head.webp"]);
  const without = compose(manifest(), {});
  assert.deepEqual(missing(without), ["hair:crop", "beard:stubble"]);
  // a part still wins over the head's own look; another value the head does not depict is still missing
  assert.deepEqual(srcs(compose(manifest({ hair: "crop" }), { hair: "slick" })), ["body.webp", "head.webp", "hair_slick.webp"]);
  assert.deepEqual(missing(compose(manifest({ hair: "crop" }), { hair: "buzz", beard: "none" })), ["hair:buzz"]);
});

test("V7.1 hair colour variants: drawn for the chosen colour, hair colour shown only when every hair layer is recoloured", () => {
  const m = manifest({ hair: "crop", beard: "stubble" });
  // jet: slick~jet and short~jet exist → both recoloured, nothing missing
  const jet = compose(m, { hair: "slick", beard: "short", hairColor: hex("jet") });
  assert.deepEqual(srcs(jet), ["body.webp", "head.webp", "beard_short~jet.webp", "hair_slick~jet.webp"]);
  assert.deepEqual(missing(jet), []);
  // ash: hair recoloured, beard has no ash variant → the plain beard is drawn and the colour is reported missing
  const ash = compose(m, { hair: "slick", beard: "short", hairColor: hex("ash") });
  assert.deepEqual(srcs(ash), ["body.webp", "head.webp", "beard_short.webp", "hair_slick~ash.webp"]);
  assert.deepEqual(missing(ash), [`hairColor:${hex("ash")}`]);
  // stubble drawn by the head in the head's colour: a recoloured hair alone does not show the colour everywhere
  assert.deepEqual(missing(compose(m, { hair: "slick", beard: "stubble", hairColor: hex("jet") })), [`hairColor:${hex("jet")}`]);
  assert.deepEqual(missing(compose(m, { hair: "slick", beard: "none", hairColor: hex("jet") })), []);
  // the depicted colour with plain parts: unchanged behaviour
  assert.deepEqual(missing(compose(m, { hair: "slick", beard: "short" })), []);
  // a colour with no variant at all: plain parts, colour missing (in the same position as before: after hair)
  assert.deepEqual(missing(compose(m, { hair: "slick", beard: "none", hairColor: hex("copper"), top: "hoodie" })), [`hairColor:${hex("copper")}`, "top:hoodie"]);
});

test("V7.1 variants are never options of their own (publicOptions)", () => {
  const eng = createRasterEngine(manifest());
  assert.deepEqual(eng.publicOptions("m", "hair"), ["crop", "slick"]);
  // the shipped manifest has no variant values: same options as before
  assert.deepEqual(publicOptions("m", "hair"), [...new Set([RASTER_MANIFEST.masters.m.depicts.hair, ...RASTER_MANIFEST.parts.filter((p) => p.gender === "m" && p.key === "hair" && p.qa.status === "ok").map((p) => p.value)])]);
});

test("V7.1 tone variants of parts: drawn for the selected tone before the tone-agnostic part, never options", () => {
  const m = manifest({ hair: "crop", beard: "stubble" });
  m.masters.m.heads!["p01~fair"] = { ...m.masters.m.heads!["p01~warm"], src: `${SYN}/head_fair.webp`, tone: "fair" };
  m.masters.m.views.bust.bodies!["medium~fair"] = { ...m.masters.m.views.bust.bodies!["medium~warm"], src: `${SYN}/body_fair.webp`, tone: "fair" };
  m.parts.push(
    { gender: "m", key: "top", value: "hoodie", view: "bust", build: "medium", layer: "top", src: `${SYN}/top_hoodie.webp`, box: [0, 700, 1024, 836], qa: ok },
    { gender: "m", key: "top", value: "hoodie", view: "bust", build: "medium", tone: "fair", layer: "top", src: `${SYN}/top_hoodie_fair.webp`, box: [0, 700, 1024, 836], qa: ok },
    { gender: "m", key: "beard", value: "short", view: "bust", tone: "fair", layer: "beard", src: `${SYN}/beard_short_fair.webp`, box: [300, 120, 400, 400], qa: ok },
  );
  const FAIR = "#E6BD9C"; // catalogue tone "fair"
  const r = compose(m, { skin: FAIR, top: "hoodie", beard: "short" });
  assert.equal(r.v5?.active, true);
  assert.deepEqual(srcs(r), ["body_fair.webp", "top_hoodie_fair.webp", "head_fair.webp", "beard_short_fair.webp"]);
  assert.deepEqual(srcs(compose(m, { top: "hoodie", beard: "short" })), ["body.webp", "top_hoodie.webp", "head.webp", "beard_short.webp"]);
  const eng = createRasterEngine(m);
  assert.deepEqual(eng.publicOptions("m", "top"), ["tee", "hoodie"]);
  assert.ok(eng.rasterSources("m").includes(`${SYN}/top_hoodie_fair.webp`));
});

test("V7.1 garment colour variants: `tee~ivory` drawn for topColor ivory, even over a base that wears the tee", () => {
  const m = manifest({ hair: "crop", beard: "stubble" });
  m.parts.push({ gender: "m", key: "top", value: "tee~ivory", view: "bust", build: "medium", layer: "top", src: `${SYN}/top_tee_ivory.webp`, box: [0, 700, 1024, 836], qa: ok });
  const ivory = "#E8E2D6";
  const r = compose(m, { topColor: ivory });
  assert.deepEqual(srcs(r), ["body.webp", "top_tee_ivory.webp", "head.webp"]);
  assert.deepEqual(missing(r), []);
  // no variant for olive: the base's black tee stays and the colour is reported missing, as before V7.1
  assert.deepEqual(missing(compose(m, { topColor: "#3B3F33" })), ["topColor:#3B3F33"]);
  assert.deepEqual(createRasterEngine(m).publicOptions("m", "top"), ["tee"]);
});
