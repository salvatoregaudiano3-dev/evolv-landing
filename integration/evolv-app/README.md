# evolv-app integration kit (avatar engine, raster manifest v3)

For the evolv-app session (Fable). Everything here was written in the landing repository and **proved on a
scratch copy of `evolv-app` at `integration/redesign-v2` (a599345)**: nothing was committed or pushed to evolv-app.
No React Native code was rendered: there is no device or simulator here.

Legend: **verified** = run here (Node 22, tsc 5.9, vitest 5.1); **implemented-untested** = compiles against the real
types, never executed on a device.

## Files

| Here | Destination in evolv-app | Status |
|---|---|---|
| `.src/adapter-v04.ts` | `packages/avatar-engine/src/adapter-v04.ts` | verified (conformance) |
| `.src/tests/adapter-v04.test.ts` | `packages/avatar-engine/tests/adapter-v04.test.ts` | verified |
| `state.ts` | `apps/mobile/src/avatar/customizer-state.ts` | verified (node --test here, vitest + tsc in the app) |
| `.src/tests/customizer-state.test.ts` | `apps/mobile/src/avatar/customizer-state.test.ts` | verified (vitest, real port) |
| `.src/rn/useAvatarCustomizer.tsx` | `apps/mobile/src/avatar/useAvatarCustomizer.tsx` | implemented-untested (tsc only) |
| `.src/rn/AvatarLayers.tsx` | `apps/mobile/src/components/avatar/AvatarLayers.tsx` | implemented-untested (tsc only) |
| `.src/rn/AvatarLayersSkia.tsx` | not applied (needs `@shopify/react-native-skia`) | implemented-untested (tsc against Skia 2.14.0 types, installed with `--no-save` in the scratch copy) |
| `app-patch.diff` | the whole change set above, excluding `vendor/` | applies with `patch -p1 --dry-run` on a clean a599345 |

`.src/` is a dot-folder on purpose: the landing's root `tsc` (`**/*.ts`) skips dot-folders, and these files import
`@evolv/contracts`, `react-native` and the app's `vendor/`, which do not resolve in the landing.

## Steps

```
# in evolv-app, on a branch
node packages/avatar-engine/scripts/import-engine.mjs --from <evolv-landing checkout> --ref 5b4fb17
patch -p1 < <evolv-landing>/integration/evolv-app/app-patch.diff        # or copy the files of the table
node apps/mobile/scripts/gen-avatar-assets.cjs                           # unchanged today: 28 files
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

`--ref 5b4fb17` is the landing commit verified here (engine sources identical to 4730860; the vendored diff
against 4915e42 is the engine of 4730860). Any later landing commit that touches `src/avatar-engine/**` or
`public/avatar/raster/**` must be re-verified. Note: `npm run check -w @evolv/avatar-engine` (named in
INTEGRATION.md) does not exist in `packages/avatar-engine/package.json`; use `typecheck` + `test`.

What the patch does besides adding files: points `createAvatarEngine` (`src/index.ts`) at `createAvatarEngineV04`;
**retires `adapter-v03.ts` and its test** (still in git history); updates the v03 mentions in `INTEGRATION.md`,
`port.ts` and `conformance.ts` comments. `public.d.ts` is unchanged (same signature). If you prefer to keep v03,
drop the two deletions from the patch and remove its conformance run: after the import, v03 fails one conformance
test (see below) because it assumes full-canvas layers.

## Results on the scratch copy (verified)

- import: 47 files, `SOURCE.json` = 5b4fb17; `tsc` of `tsconfig.json`, `tsconfig.strict.json`, `tests/consumer` pass.
- `tests/adapter-v04.test.ts`: 116 tests, 112 passed, 4 skipped. The conformance suite (26 checks) runs 4 times: the
  vendored engine with `fileExists` and `create` (26/26), and three synthetic manifests derived from the real one
  (full figure + blinks, split per gender, `vector: false`): 3 skips = `fileExists` on synthetic files, 1 skip = the
  optional vector check when the vector renderer is off. 12 snapshot-specific tests pass, including: every listed
  asset's width/height equals the real WebP header, every raster image on disk is listed, layer boxes equal the
  engine's `composeRaster`, decoded bytes equal the engine's `rasterDecodedBytes`.
- whole package: 154 tests, 147 passed, 7 skipped (the 3 pre-existing skips + the 4 above).
- **v03 after the import (before retiring it)**: `adapter-v03.test.ts` 38 tests, 37 passed, **1 failed**: conformance
  "every illustrated view resolves to ordered layers inside the declared canvas" — expected `[1024, 1536]`, got
  `[432, 336]`: v03 copies the cropped box into the layer but lists every file at the full canvas size, so
  `pixelWidth/Height` and the asset sizes disagree (a real v03 bug against manifest v3, not only a snapshot expectation).
  `vendor.test.ts`: 9 passed, 1 skipped (unchanged).
- apps/mobile: `tsc` passes with the new files; vitest 9/9 (incl. the customizer state on the real port).

## Adapter v04 behaviour

- **Cropped layers**: each layer has its `box` (`x/y/w/h`, canvas units); `pixelWidth/Height` = box × tier scale
  (boxes are multiples of 4: md = ×0.75 exactly), equal to the file. `croppedLayers: true`.
- **Tiers**: from `manifest.tiers`, smallest first (`md` 0.75, `full` 1); choice = engine `chooseTier` with the view's
  canvas width.
- **Raster engine instance**: `createRasterEngine(manifest)`; optional `manifest` option (tests/tools).
- **Split manifest**: `lazyManifest: true` when `manifest.split` is set; `ready(g)` loads `g/manifest.json` through the
  `loadManifest(file, gender)` option (file relative to `assetRoot`); calls for a gender not loaded throw
  `await ready("g") first`; a failed load can be retried. `assets.list()` before every gender is ready lists masters
  plus the loaded genders only. Today's manifest is not split, so nothing changes for the app.
- **Views**: `full` is illustrated only when both bases have a full master with body anchors (the port declares
  views for both genders at once). An option is `illustrated` only if it is drawn with QA-accepted art in every
  illustrated view that shows its slot; otherwise it is reported in `notIllustrated` and replaced by the masters'
  look (one look for every view).
- **Availability**: `illustrated` / `vector` (procedural prototype exposed, the default, same as v03) / `planned` when
  constructed with `vector: false` (then nothing at all can draw the value; `info.capabilities.vectorSvg` false).
  The app does not render the vector prototype: consider `vector: false` so options without art read "planned".
- **Blink**: eyes-closed overlays are exposed by an adapter extension `overlays(config, view, ratio)` → `{ blink? }`
  (tier-resolved layer, id `eyesClosed`, rig `head`). Port v1 cannot hand it to the app, so the illustrated blink
  clip stays `planned` and its `needs` says which is missing (art, or the port field). Today's manifest has no blinks.
- Asset keys keep v03's convention (`layer:<path>@<tier>`, `thumb:<path>`), so resolvers keyed by `asset.file` and
  `bundledAssets.ts` are unchanged.

## Contract requests (port changes for you to decide; nothing was changed in your contracts)

1. **Manifest loader**: `CreateAvatarEngineOptions.loadManifest?(file, gender): Promise<unknown>` (or an asset kind
   `"manifest"` in `AssetDescriptor`) so a split manifest can be bundled/fetched; the gender files must also be
   bundled (`gen-avatar-assets.cjs` only bundles images).
2. **Overlays**: `LayerPlan` (ok) `overlays?: { blink?: AvatarLayer<S> }`, shown while `pose().eyelid >= 0.5`; then
   the illustrated blink clip can become `ready`. Draw it at the eyelids' depth (just above `lidR` in `layerOrder`).
3. **Per-gender views**: `views(gender?)` / `illustratedViews` per gender, so a full figure delivered for one base
   can be shown for it.
4. **Evolution state**: the avatar's evolution (stage, posture, ambient, unlocks — never automatic body changes: build stays a user choice, see `AVATAR_EVOLUTION.md`) has no port surface;
   when the engine gains it, add a read-only `evolution` section (state in, look/overlay out) rather than writing
   it into `AvatarConfigV1` (schema v1 is binding).
5. **Transitions**: a way to ask for a transition between two looks (`transition(from, to)` → layer diffs + timing)
   instead of each renderer inventing one; `AvatarLayers.tsx` crossfades per z-slot meanwhile.
6. **Per-rig pose**: `AvatarPose` is provisional; with separate head/eyelid layers it needs per-rig transforms in canvas
   units of the raster plan (port version bump), as INTEGRATION.md anticipates.

## Customisation state (`state.ts`) and hook

`createAvatarCustomizer({ engine: avatarEngine, storage: AsyncStorage, migrations? })`: `load / restore / save`,
`set / apply / toggleAccessory / switchGender / undo / reset`, `snapshot()` (stable object until the next change),
`subscribe`. One look per gender (first visit carries compatible choices through `sanitize`), bounded undo, dirty
flag against the last load/save, envelope `evolv.avatar.customizer` v1 with a migration chain (built-in v0: a bare
`evolv.avatar` document), a newer stored version is never overwritten (`readOnly`, `save()` refuses), storage and
parse errors are reported, never thrown. `useAvatarCustomizer(customizer)` wraps it with `useSyncExternalStore` and
auto-loads once.

## Renderers

`AvatarLayers.tsx` (recommended): RN `Image` per layer, absolutely positioned at box × stage scale inside the
camera frame (cover/contain), per-slot crossfade started on the new image's `onLoad` (native driver), optional
`breathScale` about the bottom edge, optional blink overlay at the eyelids' depth. No new dependency.
`AvatarLayersSkia.tsx`: same plan on a Skia canvas. **Skia is not needed for a static layer stack**; adopt it for
UI-thread per-rig animation, tinting/blend/mask of raster art, snapshots for sharing, or many more layers.

## Residual risks

- Nothing rendered on iOS/Android/web: crossfade timing, `onLoad` on cached images, memory on a real phone untested.
- Metro/Expo resolution of `.ts` import extensions in `vendor/` and of `@evolv/avatar-engine/assets/*`: unverified (as before).
- Synthetic manifests prove the split/full/blink code paths only against data shaped like the engine's types; the
  real pipeline output for those features does not exist yet.
