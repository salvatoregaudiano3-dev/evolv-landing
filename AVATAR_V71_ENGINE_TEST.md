# Avatar V7.1: engine test on an experimental copy (branch `claude/evolv-avatar-engine-v71-exp`)

This branch tests the full chain on a copy of the engine:

> V7.1 asset folder → importer (layers, md tier, 4 px crops, validator) → manifest → engine (`createRasterEngine`, `composeRaster`, `rasterRenderPlan`, `createDecodeCache`) → real pixels (Chromium canvas 2D) → customisation switching (soak).

Nothing here touches evolv-app, a backend, the Motion System, or the production branches.

**Status (2026-12-13):** every measurement below was made on **stand-in assets**. The real V7.1 folder (`scratchpad/v71/assets/`) did not exist yet. Labels:

- **[Certo]**: measured or run here.
- **[Probabile]**: inferred from code that was read but not run.
- **[ipotesi]**: an assumption that needs confirmation.

## 1. What was built

| File | What it does |
|---|---|
| `scripts/avatar/v71_import.py` | Turns a V7.1 folder into `public/avatar/raster/{g}/v71/*` plus `manifest.v71.json` and `import_report.json`. Reads two formats: the production folder of `compose_v71.py assets` (`"version": "v7.1"`, converter `from_production`) and the stand-in format. Splits each base into head and body at the head-space ramp. Writes WebP with the md tier (×0.75), crops on the 4 px grid, and runs the existing `validate.validate()`. |
| `scripts/avatar/v71_standin.py` | Builds the stand-in folder. Real pieces: the masters, the m bust/full medium V7 renders, shipped hair/beard, V7 layers, derived eyes. Everything else is synthetic. |
| `scripts/avatar/v71_mock_production.py` | Rewrites the stand-in folder in the production layout (`bases/split/headAffine/tones/layers`), so the converter could be tested before the real folder existed. |
| `scripts/avatar/v71_engine_test.ts` | Node harness: <ul><li>loads the manifest in the engine;</li><li>plans every gender × build × view (master look) and, at medium, one combo per option (hair, beard, top, bottom, shoes, eye colour, skin, hair colour, garment colours, accessories);</li><li>adds `split` plans (base + head only);</li><li>checks file sizes against boxes and decoded bytes against `LOOK_DECODED_BUDGET` for both tiers;</li><li>runs a soak of N random changes with a real decoder (sharp → raw RGBA) through `createDecodeCache`.</li></ul> |
| `scripts/avatar/v71_render.mjs` | Browser harness: the real engine, transpiled on the fly, runs in headless Chromium.<ul><li>`render` draws every plan at canvas size.</li><li>`soak` makes N changes: fetch + `createImageBitmap`, LRU, `ImageBitmap.close()` on eviction, drawn on an 1800×2250 stage with `rasterFrame`. It measures JS heap (CDP, after a forced GC) and renderer/GPU RSS (`/proc`).</li></ul> |
| `scripts/avatar/v71_render_compare.py` | Compares renders against an independent numpy compositor, and the `split` plans against the delivered base, by region (head / band / body). |
| `scripts/avatar/v71_compare_reference.py` | Compares renders against the production reference compositor `compose()` of `compose_v71.py`, for imports made from a production-layout folder. |
| `src/avatar-engine/raster.ts` | Engine additions (backwards compatible, §4). |
| `tests/avatar-v71.test.ts` | 5 unit tests for the additions, added to `npm test`. |

## 2. Commands (for the real folder)

```sh
# 1. import (≈5–6 min lossy; lossless ≈10 min, but lossless breaks the file-size budget, see §3.1)
python3 scripts/avatar/v71_import.py --assets <scratch>/v71/assets --out <OUT> --fade exact --codec lossy [--map map.json]
# 2. engine: plans, memory per look, node soak (one soak per process)
nice -n 10 node --expose-gc --experimental-strip-types --no-warnings scripts/avatar/v71_engine_test.ts <OUT> 2000 1 low/full
# 3. pixels in Chromium + comparisons
nice -n 10 node scripts/avatar/v71_render.mjs <OUT> render
python3 scripts/avatar/v71_render_compare.py <OUT> <assets dir>
python3 scripts/avatar/v71_compare_reference.py <OUT> <assets dir> <repo>/scripts/avatar/v7
# 4. browser soak
nice -n 10 node scripts/avatar/v71_render.mjs <OUT> soak 2000 low full     # also: low md, default full
```

## 3. Results on stand-ins [Certo]

### 3.1 Importer

**Stand-in folder, exact fade, lossy WebP:**
- Output: 86 files (40 bodies, 6 heads, 26 parts, 14 derived eye colours), ≈328 s.
- Validator: **0 errors**, 26 warnings (missing QA reports for the parts).

**Mock production folder** (the same pixels, written in the `compose_v71.py` layout, read by the converter):
- Output: 76 files (40 bodies, 6 heads, 26 parts, 4 derived), 318 s; validator 0 errors.
- Body affines match the direct import within ≤3e-14, and head anchors are identical. **The converter reproduces the direct import.**
- There are only 4 derived layers because the production folder carries only green and blue eyes.

**Head/body split on the bust: head·w over body vs the delivered base** (premultiplied, 0–255):

| Mode | Max | Mean | Pixels > 2 |
|---|---|---|---|
| exact, before encoding | 0.84 (m) / 0.92–0.96 (f) | ≤ 0.001 | 0 |
| exact, published lossy | 18–47 (codec) | ≈ 2.0–2.4 | — |
| exact, lossless | 0.84 / 0.92 | — | — |
| spec (fade rampTop→rampBottom) | 84 (m) / 63 (f) | — | 17,855 (m) |

- Published lossy p99 is ≈ 8–9.
- **Lossless breaks the file-size budget:** the validator reports 72 errors, all file-size budget errors.
- The spec-mode error is the master's jaw showing through the regenerated band: diff = r·w·(M−G). **Exact mode is required.** It fades over the K = 16 rows above rampTop, where base = master, and gives the body the complementary alpha a(1−w)/(1−w·a).

### 3.2 Engine

- Load time 0.7–0.8 ms; manifest 72 KB.
- 116 plans (stand-in) / 108 plans (mock production); V5 active 116/116 and 108/108; 0 errors.
- **No look over `LOOK_DECODED_BUDGET` on either tier.**

| Decoded per look (MB), full tier / md | Budget | Stand-in |
|---|---|---|
| m bust | 16 / 9 | 5.86–8.24 / 3.30–4.63 |
| m full | 21 / 12 | 6.78–10.22 / 3.81–5.75 |
| f bust | 16 / 9 | 5.85–10.54 / 3.29–5.93 |
| f full | 21 / 12 | 6.18–11.27 / 3.47–6.34 |

### 3.3 Pixels (Chromium canvas 2D)

**Renders vs an independent compositor:**
- Bust: max 4.2, mean ≤ 0.98, p99 ≤ 2.0.
- Full view: max 58–73 at head edges, p99 ≤ 4.2. This is a resampling-filter difference, not a wrong placement.

**`split` plans (base + head) vs the delivered base:**

| Import | Bust | Full view |
|---|---|---|
| lossless | all regions max ≤ 3.0, p99 ≤ 2 | band/body max 1.3; head max 70–87, p99 13 (synthetic) / 40 (m medium) |
| lossy | mean ≤ 4.1, p99 ≤ 12, max 48 | — |

- The full-view head error has two causes. First, the head drawn at ≈0.43 scale by the browser's filter differs from the base's own downscale. Second, for the real m full medium, the affine was *fitted* by me.
- **Needs the exact affine and resampler of the production bases (§6).**

**Renders vs the production `compose()`** (mock production folder, the layers the engine chose to draw; 137 looks):
- Bust: mean ≤ 2.8, p99 ≤ 18, max 71.
- Full view: mean ≤ 2.7, p99 ≤ 10, max 88.5 (the m medium head, as above).
- Median mean is 2.3, which is the lossy codec level.
- 15 looks were skipped because head-group layers have no `full` copy in the mock.
- **The engine reproduces `compose()` up to the codec and the full-view head resampling.**

### 3.4 Soaks: random customisation changes

0 errors, 0 V4 fallbacks and 0 looks over budget in every run.

**Node** (real decoding into raw buffers, 2000 changes, one process each):

| Device / tier | ms/change p95 (max) | Peak look | Cache peak / budget | Decodes / evictions | RSS max | RSS slope, 2nd half |
|---|---|---|---|---|---|---|
| low / full | 39.6 (81) | 14.69 MB | 47.98 / 48 MB | 382 / 355 | 392 MB | +1.51 MB/100 |
| low / md | 22.2 (64) | 8.26 MB | 48 / 48 MB | 253 / 211 | 279 MB | +2.05 MB/100 |
| default / full | 29.3 (86) | 14.69 MB | 95.99 / 96 MB | 221 / 174 | 441 MB | +0.35 MB/100 |

- In every run, `external` memory after clearing the cache returns to about the cache budget, with an external slope of about 0.
- The RSS slope is allocator retention of freed decode buffers, not live objects [Probabile].
- Mock production, 1000 changes, low/full: same picture (p95 34 ms, RSS slope +0.94 MB/100).

**Chromium** (`createImageBitmap`, `close()` on eviction, 1800×2250 stage, 2000 changes):

| Device / tier | Time | ms/change p50 / p95 (max) | Cache peak | Live bitmaps max | JS heap max | Renderer RSS max | Renderer slope |
|---|---|---|---|---|---|---|---|
| low / full | 44.8 s | 15.8 / 56.4 (269) | 48 MB | 30 | 1.55 MB | 222 MB | +1.81 MB/100 |
| low / md | 37.1 s | 14.0 / 40.5 (387) | 48 MB | 51 | 1.55 MB | 220 MB | +0.22 MB/100 |
| default / full | 39.0 s | 14.7 / 46.5 (174) | 95.96 MB | 57 | 1.55 MB | 249 MB | +0.12 MB/100 |

- Live bitmaps always equal the cache entries (no leaked bitmap). JS heap is flat. No page errors.
- This is desktop Chromium on a shared 4-CPU container with a software GPU: **not a phone measurement**. GPU-process RSS reads 0 because rasterisation runs in-process.

"Looks with something missing": 1335–1505 of 2000. This is coverage, not errors. The random walk picks hair colours, garment colours and styles with no delivered layer. The engine reports these as `missing` and draws the base; §5 explains why.

### 3.5 Existing suite

- `npm test`: **147/147 pass** (the baseline was 142; +5 new tests).
- `tsc -p tsconfig.engine.json` and `tsc --noEmit`: OK.
- eslint on the touched files: 0 errors.
- No threshold was changed.

## 4. Engine additions (in `src/avatar-engine/raster.ts`, backwards compatible)

| Addition | Why V7.1 needs it |
|---|---|
| `head.depicts` (`RasterHead`/`ManifestHead`): a V5 part-only key (hair, beard) whose value equals what the head depicts is not reported missing | The V7.1 head is cut from a base, so it already shows its hair and stubble. |
| Colour variants `style~colour`: hair/beard follow `hairColor` (id from the hair swatches); top/bottom/shoes follow `topColor`/`bottomColor`/`shoesColor` (id from `GARMENT_COLORS`). The colour slot counts as satisfied only when every drawn layer of it is a variant, or when none is and the depicted colour equals the chosen one. Variants are not public options (`publicOptions` hides values with `~`). | The V7.1 layers are pre-rendered per colour. The engine has no raster tint, and `colour.ts` rules out per-render hair tint. |
| Tone variants (`part.tone`): looked up first for the selected skin tone; not options | `compose_v71.py` writes tone copies of beard/hair/headAcc/top/bodyAcc layers. |

**Consequence for the app:** these require **a new engine `--ref`** in the app kit. **The manifest stays the same V5 schema** (new optional fields only). The adapter needs no change for drawing [Probabile]: it calls `composeRaster` / `rasterRenderPlan` and merges `derived` as before.

## 5. Format changes the app kit would need (integration/evolv-app, README V5/V6)

1. **Engine ref** with the §4 additions (required for hair colour, garment colour and per-tone layers). Without it, V7.1 still renders base + head + plain-id parts. Every colour/tone variant is then ignored and the slot is reported missing [Probabile: the shipped engine has no `~` lookup].
2. **Manifest paths:** files go under `/avatar/raster/{g}/v71/`. The bust `chestY` is 1300, and the full view is `{v5: true, bodies}` as in V6, so there is no schema change [Certo].
3. **Editor (`colour.ts` / editor port):** the editor does not know the colour variants. It will still report hair colour as "needs-render", and garment colours are not editor slots yet [Probabile, from reading `app-patch.diff`]. Exposing them needs an editor change (availability = a `style~colourId` part exists).
4. **Defaults:** `DEFAULTS.topColor/bottomColor/shoesColor` is black (#141416), and no V7.1 garment is black. A plain "joggers" pick with the default colour is therefore *missing* in the full view [Certo, harness]. Either deliver the default colour, or the app must set the garment colour to one that was delivered.
5. **Derived eye colours:** the production folder has only green and blue (the shipped kit has 7 per gender). The app kit's test `expect(derived.length).toBe(7)` would fail on a V7.1-only manifest [Probabile]. The importer can take the other 5 from `v71/derived` on request.
6. **`~` collision:** `asset-schema.ts` plans `topTucked` as `<top>~tucked`, and the colour variants also use `~`. One of the two needs a different separator before tucked tops exist.

## 6. What I need for the real assets

1. **`headAffine` convention.** I read it as master **index** px → canvas index px (as `cv2.warpAffine` uses it in `compose_v71.py`), converted to the engine's continuous convention with `v5.to_css`. Confirm [ipotesi]. For the full view, I also need the resampler the bases were made with, or pre-scaled full-view heads (`full` copies) if the head edge error in §3.3 is not acceptable.
2. **Catalogue mapping of layer ids** (`OPTION_MAP` in `v71_import.py`, overridable with `--map`). All of these are [ipotesi]:
   - m: hair_b→buzz, hair_c→slick, beard_1→stubble, beard_2→short;
   - f: hair_b→long, hair_c→bob;
   - top_white→tee~ivory (no white in `GARMENT_COLORS`), top_olive→tee~olive;
   - bottom_joggers→joggers~stone, **bottom_jeans→leggings~navy (placeholder: no jeans id in the catalogue)**;
   - shoes_white→minimal, shoes_run→trainers; glasses/watch→accessories.
3. **Head depicts:** what hair and beard the bases show (assumed m crop + stubble, f ponytail). Also, is stubble baked into the head? If so, every m hair colour is "missing" unless beard = none or a `stubble~colour` variant exists [Certo on stand-ins].
4. **Tone ids:** I assume the `tones` keys equal the engine `SKIN_TONES` ids and the master tone is m warm / f beige [ipotesi]. I also assume tones exist for the medium build only. Other builds then fall back as V4 in other tones, so the soak only walks to existing bodies.
5. **Hair colour ids** in `hair_b~chestnut` etc. must be `HAIR_COLORS` ids, or the mapping table must cover them.

## 7. Limits

- Every number here comes from stand-ins. Only two bases are real V7 renders (m bust/full medium).
- Browser memory is desktop Chromium with a software GPU, not a phone.
- Lossy WebP dominates the published error; the validator's file-size budgets do not allow lossless.
