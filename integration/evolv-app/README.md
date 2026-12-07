# evolv-app integration kit (avatar engine, raster manifest v3, editor V4)

For the evolv-app session (Fable). Everything here was written in the landing repository and **proved on a
scratch copy of `evolv-app` at `integration/redesign-v2` (f20edca, which already contains the v04 kit imported at
c28e168)**: nothing was committed or pushed to evolv-app. No React Native code was rendered: there is no device or
simulator here.

Legend: **verified** = run here (Node 22, tsc, vitest); **implemented-untested** = compiles against the real types,
never executed on a device.

## What V4 adds (on top of the v04 kit the app already has)

- **Derived eye colours** (engine `colour.ts`, published by the pipeline in manifest `derived` + 14 files × 2 tiers):
  the adapter merges them into its raster engine as parts, so the 7 derived iris colours (+ the master's brown) are
  `illustrated` options drawn by `resolveLayers`, listed by `assets.list()`, bundled by `gen-avatar-assets.cjs`
  (56 assets, was 28). Eye colour: **8/8 per base**.
- **Editor extension** (`editor-port.ts`, no change to port v1 types): `editorExtension(avatarEngine)` →
  `{ editor(config, view), applyOption(config, slot, id), colours(gender, slot) }`. `editor()` is the engine's V4
  editor model: per slot `working` options (each proven to change the raster plan), the slot's single `fixed` look,
  and `planned` options (never selectable, with `requires`: the asset ids that would make them work), plus
  thumbnails resolved through the app's resolver and a crop `region` per slot.
- **`AvatarEditorV4.tsx`** (implemented-untested): reference editor driven only by that model; tabs = slots with
  working options; ≥ 44 pt tiles (thumbnail, or the option's own plan cropped to the slot region, swatch dot for
  colours); planned options only in a collapsed "Coming with new art" group when `showPlanned`
  (`SHOW_PLANNED_AVATAR_OPTIONS`), disabled, with their asset need; otherwise only counted. This is the fix for the
  owner's iPhone report ("too many options show PLANNED and change nothing"): `features/entry/AvatarEditor.tsx`
  today lists planned options as choosable outlines.
- **Breathing = rigid lift**: `AvatarLayers` gains `breathLift` (canvas units, engine `sampleIdle(t).breathLift`,
  ≤ 3 px up, no scaling: a scale stretches the flattened face). Blink only when an eyes-closed overlay exists:
  none is published, so no blink.

Working options today (editor model, bust view, default look): **male 15** (eye colour 8, hairstyle 2, beard 2,
top 3), **female 8** (eye colour 8). Everything else (skin, hair colour, face presets/features, build, bottom,
shoes, accessories, full figure) needs art: male 135 planned, female 129 planned. Full view: no full master.

## V5 (engine: independent head and body) — added in the landing, not yet applied to the app

Engine contract: `AVATAR_V5_CONTRACT.md` (landing). What the kit gains, all optional for a V4 manifest (no V5 field →
plans byte-for-byte as before, verified in the landing):

- **Manifest** `masters[g].heads` (`${preset}~${tone}` → head on the bust canvas) and `masters[g].views[view].bodies`
  (build or `${build}~${tone}` → body base + `head` affine [a,b,c,d,e,f]); statuses `ok` / `experimental` /
  `needs-fix` / `derived`. The adapter uses only `ok` (+ `derived` heads): no experimental art reaches the app.
- **Layers**: head-group layers (head, hair, beard, head accessories, derived iris, eyes-closed overlay) carry
  `transform` = the body's `head` affine: drawn at their box in **bust** canvas units, then mapped onto the plan's
  canvas. Port v1 `AvatarLayer` has no such field: `editor-port.ts` adds the type-only `AvatarLayerV5<S>`
  (`AvatarLayer<S> & { transform? }`), `adapter-v04.ts` `toLayer` sets it (no new runtime export). **Contract request:**
  `AvatarLayer.transform?` in port v2.
- **Renderers**: `AvatarLayers.tsx` applies it as a style transform about the layer's top-left corner (translate ·
  rotate · skewX · scale, `transformOrigin` → RN ≥ 0.73); `AvatarLayersSkia.tsx` wraps the layer in a `Group` transform
  (Skia `skewX` = factor). The decomposition is the engine's `affineDecompose` (unit-tested in the landing; the RN
  placement formula was checked numerically against it, max error 2e-13 pt). **implemented-untested**: no V5 art
  exists, nothing rendered, not type-checked against react-native here.
- **Assets**: heads and bodies are listed by the engine's `rasterSources`, so `assets.list()` / `gen-avatar-assets.cjs`
  bundle them like any layer (none today).
- **Catalogue (E2)**: 8 builds per gender (`very-slim`, `slim`, `medium` default, `athletic`, `muscular`,
  `stocky` m / `curvy` f, `full`, `very-full`); former ids migrate in `sanitize` (`lean`→`medium`, `solid`→`full`,
  `broad`→`stocky`), so stored looks and `customizer-state` documents keep loading without a warning. Face preset
  p08 is now "Full". Editor (bust, default look): male 15 working / 137 planned, female 8 / 131 (two more builds).
- **Editor**: with V5 bodies in the bust the build slot is shown and evaluated there; build / skin / preset are
  `working` only where a body / head with an allowed status exists (plan diff, as before).

**`app-patch.diff` was NOT regenerated for V5**: the kit procedure needs a scratch clone of evolv-app (f20edca) to
re-import the engine and re-run the app's conformance suite; that was not done in this session. The diff below is
still the V4 one (`--ref 1f3001b`). To refresh: import the engine at the V5 commit, copy `.src/` files over the app
(adapter, editor-port, rn/*), run the steps below, then `git diff > app-patch.diff` excluding `vendor/`.

## Files

| Here | Destination in evolv-app | Status |
|---|---|---|
| `.src/adapter-v04.ts` | `packages/avatar-engine/src/adapter-v04.ts` | verified (conformance + editor tests) |
| `.src/editor-port.ts` | `packages/avatar-engine/src/editor-port.ts` (+ re-export in `index.ts`, `public.d.ts`) | verified (tsc incl. consumer probe, tests) |
| `.src/tests/adapter-v04.test.ts` | `packages/avatar-engine/tests/adapter-v04.test.ts` | verified |
| `.src/tests/public-entry.test.ts` | `packages/avatar-engine/tests/public-entry.test.ts` (new export name) | verified |
| `state.ts` | `apps/mobile/src/avatar/customizer-state.ts` | verified (already in the app, unchanged) |
| `.src/tests/customizer-state.test.ts` | `apps/mobile/src/avatar/customizer-state.test.ts` | verified (already in the app) |
| `.src/rn/useAvatarCustomizer.tsx` | `apps/mobile/src/avatar/useAvatarCustomizer.tsx` | implemented-untested (already in the app) |
| `.src/rn/AvatarLayers.tsx` | `apps/mobile/src/components/avatar/AvatarLayers.tsx` (app version + `breathLift`) | implemented-untested (tsc only) |
| `.src/rn/AvatarEditorV4.tsx` | `apps/mobile/src/components/avatar/AvatarEditorV4.tsx` | implemented-untested (tsc only) |
| `.src/rn/AvatarLayersSkia.tsx` | not applied (needs `@shopify/react-native-skia`) | implemented-untested |
| `app-patch.diff` | the change set above on f20edca, excluding `vendor/` (9 files, incl. regenerated `bundledAssets.ts`) | `git apply --check` clean on a fresh clone of f20edca |

`.src/` is a dot-folder on purpose: the landing's root `tsc` (`**/*.ts`) skips dot-folders, and these files import
`@evolv/contracts`, `react-native` and the app's `vendor/`, which do not resolve in the landing.

## Steps

```
# in evolv-app, on a new branch from integration/redesign-v2 (verified at f20edca)
node packages/avatar-engine/scripts/import-engine.mjs --from <evolv-landing checkout> --ref 1f3001b
git apply <evolv-landing>/integration/evolv-app/app-patch.diff
node apps/mobile/scripts/gen-avatar-assets.cjs                           # 56 assets (patch already contains the result)
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

`--ref 1f3001b` is the landing commit verified with this exact procedure (branch `v4d`, merged into
`claude/evolv-avatar-25d-v03`; later V4-D commits touch only `integration/**`, docs and tests, not the vendored
`src/avatar-engine/**`, `public/avatar/raster/**`, `tests/avatar-engine.test.ts`). Any later commit that touches those
paths must be re-verified. Then wire `AvatarEditorV4` into the Avatar creation screen (see FABLE_PROMPT.md).

## Results on a scratch copy of evolv-app f20edca (verified, 2026-12-07)

- import at 1f3001b: 83 files (39 changed: derived eye layers, editor model, colour, face presets, …).
- **Before the patch** (old v04 adapter on the new engine): avatar-engine 147 passed / 1 failed / 7 skipped — "every
  listed asset has the pixel size of the real file, and every raster image is listed": the 28 derived eye files were
  not listed (the old adapter ignores manifest `derived`).
- **After the patch**: `npm run typecheck -w @evolv/avatar-engine` (tsconfig, strict, consumer probe) pass;
  `npm test -w @evolv/avatar-engine`: 4 files, **158 tests, 151 passed, 7 skipped, 0 failed** (conformance 26/26 on
  the real engine and the 3 synthetic manifests; 4 new editor/derived-colour tests: every working option changes
  the plan, planned never selectable, eye colour 8/8 drawn from real files, guard refuses an engine without the
  extension).
- `npm run typecheck -w @evolv/mobile` passes; `npm test -w @evolv/mobile`: 10 files, **61/61** (after
  `gen-avatar-assets.cjs`; without it `engine.test.ts` fails: 28 unbundled eye assets, as intended).
- `app-patch.diff` applies with `git apply --check` on a fresh clone of f20edca.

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

0. **Editor model** (new, V4): fold `editor-port.ts` (`editor`, `applyOption`, `colours`) into a port v2, or keep the
   extension + `editorExtension()` guard (one new runtime export of `@evolv/avatar-engine`; `public-entry.test.ts`
   updated accordingly). Also: `AvatarPose.breathOffsetY` should carry the raster lift (`sampleIdle().breathLift`).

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

- `AvatarEditorV4` and the `breathLift` prop were never rendered; crop tiles mount one `AvatarLayers` per tile
  (base + option layer, same sources as the stage): check image-cache sharing and memory on a real phone.

- Nothing rendered on iOS/Android/web: crossfade timing, `onLoad` on cached images, memory on a real phone untested.
- Metro/Expo resolution of `.ts` import extensions in `vendor/` and of `@evolv/avatar-engine/assets/*`: unverified (as before).
- Synthetic manifests prove the split/full/blink code paths only against data shaped like the engine's types; the
  real pipeline output for those features does not exist yet.
