/**
 * Colour realisation records (src/avatar-engine/colour.ts) — lookups, and consistency with the measured study
 * (scripts/avatar/reports/colour/colour_study.json) and the derive() output (derived/derived.json).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const K = await import("../src/avatar-engine/colour.ts");
const E = await import("../src/avatar-engine/index.ts");
const study = JSON.parse(readFileSync(new URL("../scripts/avatar/reports/colour/colour_study.json", import.meta.url), "utf8"));
const derivedUrl = new URL("../scripts/avatar/reports/colour/derived/derived.json", import.meta.url);
const derived = JSON.parse(readFileSync(derivedUrl, "utf8"));

test("exported from the engine index", () => {
  assert.equal(typeof E.colourAvailability, "function");
});

test("rendered colours: what the masters depict", () => {
  for (const g of ["m", "f"] as const) {
    assert.equal(K.colourAvailability(g, "eyeColor", "brown").status, "rendered");
    assert.equal(K.colourAvailability(g, "topColor", "#141416").status, "rendered");
  }
  assert.equal(K.colourAvailability("m", "skin", "warm").status, "rendered");
  assert.equal(K.colourAvailability("f", "skin", "beige").status, "rendered");
  assert.equal(K.colourAvailability("m", "hairColor", "espresso").status, "rendered");
});

test("eye colours: 7 derived + 1 rendered per gender, by id or hex, with a layer aligned on the eyes", () => {
  for (const g of ["m", "f"] as const) {
    const cov = K.colourCoverage(g, "eyeColor");
    assert.deepEqual(cov.rendered, ["brown"]);
    assert.equal(cov.derived.length, 7);
    assert.equal(cov["needs-render"].length, 0);
    const blue = K.colourAvailability(g, "eyeColor", "#41618a");
    assert.equal(blue.status, "derived");
    assert.equal(blue.id, "blue");
    const l = blue.layer!;
    const anc = E.RASTER_MANIFEST.masters[g].views.bust.anchors;
    assert.ok(l.x < anc.eyeL[0] && l.x + l.w > anc.eyeR[0], "layer spans both eye anchors");
    assert.ok(l.y < anc.eyeL[1] && l.y + l.h > anc.eyeL[1]);
    assert.equal(l.status, "derived");
  }
});

test("hair, brows, skin: nothing derived; light colours need renders; garment candidates stay needs-render", () => {
  for (const g of ["m", "f"] as const) {
    assert.equal(K.colourCoverage(g, "hairColor").derived.length, 0);
    assert.equal(K.colourCoverage(g, "skin").derived.length, 0);
    for (const id of ["copper", "sand", "platinum", "silver", "jet"]) assert.equal(K.colourAvailability(g, "hairColor", id).status, "needs-render");
    assert.equal(K.colourAvailability(g, "browColor", "copper").status, "needs-render");
    const navy = K.colourAvailability(g, "topColor", "navy");
    assert.equal(navy.status, "needs-render");
    assert.match(navy.note ?? "", /candidate/);
  }
  assert.equal(K.colourCoverage("m", "skin").rendered.length + K.colourCoverage("f", "skin").rendered.length, 2);
});

test("unknown values are not invented", () => {
  const a = K.colourAvailability("m", "eyeColor", "#123456");
  assert.equal(a.status, "needs-render");
  assert.equal(a.id, null);
});

test("records match the measured study and the derive() output", () => {
  const recs = derived.layers as { gender: string; slot: string; id: string; value: string; src: string; x: number; y: number; w: number; h: number; metrics: Record<string, number> }[];
  assert.equal(recs.length, K.DERIVED_COLOUR_LAYERS.length, "same number of derived layers");
  for (const l of K.DERIVED_COLOUR_LAYERS) {
    const r = recs.find((x) => x.gender === l.gender && x.slot === l.slot && x.id === l.id);
    assert.ok(r, `${l.gender} ${l.slot} ${l.id} in derived.json`);
    assert.deepEqual([r.src, r.x, r.y, r.w, r.h, r.value.toUpperCase()], [l.src, l.x, l.y, l.w, l.h, l.value.toUpperCase()]);
    for (const k of Object.keys(l.metrics)) assert.equal(l.metrics[k], r.metrics[k], `${l.src} ${k}`);
    assert.ok(existsSync(new URL(`../scripts/avatar/reports/colour/derived/${l.src}`, import.meta.url)), `${l.src} exists`);
    // passes the thresholds of the study
    const qa = study.thresholds.eye;
    assert.ok((l.metrics.outsideDE as number) <= qa.outsideDE && (l.metrics.catchlightDE as number) <= qa.catchlightDE);
    assert.ok((l.metrics.lumaCorr as number) >= qa.lumaCorr && (l.metrics.clipPct as number) <= qa.clipPct);
    assert.equal(study.eye[l.gender].colours[l.id].pass, true);
  }
  // hair: the study derives nothing either
  for (const [id, c] of Object.entries(study.hair.colours) as [string, { perSource: Record<string, { status: string }> }][])
    for (const s of Object.values(c.perSource)) assert.notEqual(s.status, "derived", `hair ${id} not derived`);
  assert.equal(study.skin.pass, false);
  for (const g of ["m", "f"]) for (const id of ["graphite", "navy"]) assert.match(study.garments[g][id].verdict, /candidate/);
});
