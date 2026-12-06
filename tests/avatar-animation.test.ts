import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDLE_BOUNDS,
  IDLE_REST,
  RASTER_IDLE_CLIPS,
  activeIdleClips,
  rasterIdleMatrices,
  rasterRigMatrices,
  REST,
  sampleIdle,
  seededBlinkOn,
  seededBlinkWindows,
} from "../src/avatar-engine/index.ts";

const ALL_ART = { blinkOverlay: true, headLayer: true, eyelidLayers: true };

test("idle registry: ready clips move the whole figure only; head/eyelid clips planned with needs", () => {
  for (const c of RASTER_IDLE_CLIPS) {
    if (c.status === "ready") assert.deepEqual(c.rigs, ["upper"], c.id);
    else assert.ok(c.needs && c.needs.length > 10, c.id);
  }
  assert.deepEqual(RASTER_IDLE_CLIPS.filter((c) => c.status === "planned").map((c) => c.id).sort(), ["eyelidBlink", "headSway"]);
  // today's art: no overlay, no head layer → only breathing + weight shift run
  assert.deepEqual(activeIdleClips(), ["breathing", "weightShift"]);
  assert.deepEqual(activeIdleClips({ art: { blinkOverlay: true } }), ["breathing", "weightShift", "blinkOverlay"]);
});

test("idle sampling is bounded over a long horizon", () => {
  for (let t = 0; t < 600; t += 0.037) {
    const p = sampleIdle(t, { seed: 42, art: ALL_ART });
    assert.ok(p.breathScale >= IDLE_BOUNDS.breathScale[0] && p.breathScale <= IDLE_BOUNDS.breathScale[1]);
    assert.ok(p.swayX >= IDLE_BOUNDS.swayX[0] && p.swayX <= IDLE_BOUNDS.swayX[1]);
    assert.ok(p.swayRot >= IDLE_BOUNDS.swayRot[0] && p.swayRot <= IDLE_BOUNDS.swayRot[1]);
    assert.ok(p.headRot >= IDLE_BOUNDS.headRot[0] && p.headRot <= IDLE_BOUNDS.headRot[1]);
    assert.ok(p.blink === 0 || p.blink === 1);
  }
  assert.deepEqual(sampleIdle(NaN), IDLE_REST);
});

test("idle sampling is frame-rate independent and deterministic", () => {
  const run = (fps: number, seconds: number) => {
    let t = 0;
    const dt = 1 / fps;
    for (let i = 0; i < Math.round(seconds * fps); i++) t += dt;
    return t;
  };
  for (const target of [3, 7.5, 31]) {
    const a = run(24, target), b = run(120, target);
    const pa = sampleIdle(target, { seed: 7, art: ALL_ART });
    assert.deepEqual(sampleIdle(target, { seed: 7, art: ALL_ART }), pa);
    // accumulated clocks differ by float noise only → pose differs by a negligible amount
    const qa = sampleIdle(a, { seed: 7 }), qb = sampleIdle(b, { seed: 7 });
    assert.ok(Math.abs(qa.swayX - qb.swayX) < 1e-6 && Math.abs(qa.breathScale - qb.breathScale) < 1e-9);
  }
});

test("seeded blink schedule: intervals 2.5–5.5 s (double blinks aside), short closures, seed-dependent", () => {
  const w = seededBlinkWindows(3, 0, 400);
  assert.ok(w.length > 70 && w.length < 190);
  const singles: number[] = [];
  for (let i = 0; i < w.length; i++) {
    assert.ok(w[i][1] - w[i][0] > 0.05 && w[i][1] - w[i][0] <= 0.2);
    if (i && w[i][0] - w[i - 1][1] > 0.5) singles.push(w[i][0]);
  }
  for (let i = 1; i < w.length; i++) {
    const gap = w[i][0] - w[i - 1][0];
    assert.ok(gap > 0.3 && gap <= 5.5 + 1e-9, `gap ${gap}`);
  }
  assert.notDeepEqual(seededBlinkWindows(3, 0, 60), seededBlinkWindows(4, 0, 60));
  assert.deepEqual(seededBlinkWindows(3, 100, 20), w.filter(([a, b]) => b > 100 && a <= 120));
  // overlay on exactly inside windows
  for (const [a, b] of w.slice(0, 20)) {
    assert.equal(seededBlinkOn(3, (a + b) / 2), true);
    assert.equal(sampleIdle((a + b) / 2, { seed: 3, art: { blinkOverlay: true } }).blink, 1);
    assert.equal(sampleIdle((a + b) / 2, { seed: 3 }).blink, 0, "no overlay art → no blink");
  }
  assert.ok(singles.length > 0);
});

test("reduced motion → rest pose; matrices: today every rig moves together and rest = identity-equivalent", () => {
  assert.deepEqual(sampleIdle(12.3, { reducedMotion: true, art: ALL_ART }), IDLE_REST);
  const canvas = { w: 1024, h: 1280 };
  const rest = rasterIdleMatrices(canvas, IDLE_REST);
  for (const m of Object.values(rest)) m.forEach((v, i) => assert.ok(Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-9));
  const p = sampleIdle(5.2, { seed: 1, art: ALL_ART });
  const today = rasterIdleMatrices(canvas, p);
  assert.deepEqual(today.head, today.upper, "no separate head layer: head sway ignored");
  const planned = rasterIdleMatrices(canvas, p, { headLayer: true });
  assert.notDeepEqual(planned.head, planned.upper);
  // breathing only == existing rasterRigMatrices (amplitude 1)
  const br = rasterIdleMatrices(canvas, { ...IDLE_REST, breathScale: 1.004 });
  const ref = rasterRigMatrices(canvas, { ...REST, breathScale: 1.004 }, { amplitude: 1 });
  br.upper.forEach((v, i) => assert.ok(Math.abs(v - ref.upper[i]) < 1e-9));
  // the bottom-centre pivot stays put while swaying/breathing (no foot sliding beyond swayX)
  const m = rasterIdleMatrices(canvas, { ...IDLE_REST, breathScale: 1.006, swayRot: 0.25, swayX: 0 }).upper;
  const x = m[0] * 512 + m[2] * 1280 + m[4], y = m[1] * 512 + m[3] * 1280 + m[5];
  assert.ok(Math.abs(x - 512) < 1e-6 && Math.abs(y - 1280) < 1e-6);
});
