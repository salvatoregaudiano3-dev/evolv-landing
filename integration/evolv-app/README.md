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

## V5 (motore: testa e corpo indipendenti) — aggiunto nella landing, non ancora applicato all'app

Contratto del motore: `AVATAR_V5_CONTRACT.md` (landing). Ogni aggiunta è facoltativa: con un manifest V4 (nessun campo
V5) i piani restano identici byte per byte (verificato nella landing).

- **Manifest**: `masters[g].heads` (`${preset}~${tone}` → testa sulla tela busto) e `masters[g].views[vista].bodies`
  (corporatura oppure `${build}~${tone}` → base del corpo + affine `head` [a,b,c,d,e,f]); stati `ok` / `experimental` /
  `needs-fix` / `derived`. L'adapter usa solo `ok` (più le teste `derived`): nessuna arte sperimentale arriva all'app.
- **Livelli**: i livelli del gruppo testa (testa, capelli, barba, accessori della testa, iride derivata, occhi chiusi)
  portano `transform` = l'affine `head` del corpo: si disegnano nel loro box in unità della tela **busto**, poi l'affine li
  porta sulla tela del piano. `AvatarLayer` della porta v1 non ha questo campo: `editor-port.ts` aggiunge il tipo
  `AvatarLayerV5<S>` (`AvatarLayer<S> & { transform? }`, solo tipo), `adapter-v04.ts` lo imposta in `toLayer` (nessun
  nuovo export a runtime). **Richiesta di contratto:** `AvatarLayer.transform?` nella porta v2.
- **Renderer**: `AvatarLayers.tsx` la applica come trasformazione di stile attorno all'angolo in alto a sinistra del
  livello (translate · rotate · skewX · scale, `transformOrigin` → RN ≥ 0.73); `AvatarLayersSkia.tsx` avvolge il livello
  in un `Group` trasformato (in Skia `skewX` è il fattore). La scomposizione è `affineDecompose` del motore (con test
  nella landing; la formula di posizionamento RN è stata verificata numericamente, errore massimo 2e-13 pt).
  **Implementato, non provato**: nessuna arte V5, nulla disegnato, nessun controllo di tipi contro react-native qui.
- **Asset**: teste e corpi sono elencati da `rasterSources`, quindi `assets.list()` e `gen-avatar-assets.cjs` li
  includono come ogni livello (oggi nessuno).
- **Catalogo (E2)**: 8 corporature per genere (`very-slim`, `slim`, `medium` predefinita, `athletic`, `muscular`,
  `stocky` m / `curvy` f, `full`, `very-full`); gli id precedenti migrano in `sanitize` (`lean`→`medium`, `solid`→`full`,
  `broad`→`stocky`), quindi look salvati e documenti di `customizer-state` si caricano senza avvisi. Il preset p08 ora
  è "Full". Editor (busto, look predefinito): uomo 15 funzionanti / 137 pianificate, donna 8 / 131 (due corporature in più).
  **Proporzioni (dal commit `358b4a5`)**: `BUILDS` porta i rapporti V5 calibrati (fit delle corporature: 12/14 misure
  entro ±3 %); restano fuori bersaglio la spalla −11 % e la vita −9 % di `very-full` f e il collo di `very-full` +15 % m /
  +17,5 % f.
- **Editor**: con corpi V5 nel busto lo slot corporatura compare ed è valutato lì; corporatura, carnagione e preset sono
  `working` solo dove esiste un corpo / una testa con stato ammesso (diff dei piani, come prima).

**`app-patch.diff` è stato rigenerato (2026-12-08)** per V5 + busto 1536 su una copia di prova di evolv-app f20edca, con
import del motore `--ref 358b4a5` (ramo `claude/evolv-avatar-engine-bust1536`: V5 + busto 1536 + corporature V5
calibrate; la prima verifica era su `68bee0e`, la patch è identica byte per byte): vedi
"Risultati V5 + busto 1536" più sotto. Il transform V5 resta **implemented-untested** a schermo (nessuna arte V5, nessun
dispositivo): verificato solo il typecheck del renderer contro i tipi react-native dell'app.

## Busto 1536×1536, ritaglio, cache LRU, caricamento selettivo — aggiunto nella landing, non ancora applicato all'app

Ramo della landing `claude/evolv-avatar-engine-bust1536`; dettagli e misure in `AVATAR_ENGINE_BUST1536.md`. Ogni campo è
facoltativo: **con il manifest pubblicato oggi (busto 1024×1536) i piani sono identici byte per byte** (test con
impronta di 287 piani sul motore precedente). Il manifest pubblicato resta 1024×1536 finché le basi non sono rigenerate.

- **Manifest**: `masters[g].views.bust.canvas` può essere 1536×1536; `origin` [256, 0] dice dove sta lo spazio testa
  1024×1536; `box` della vista = ritaglio della base sul contenuto. Tutto ciò che vive nel busto è a +256 px in x;
  le affini `head` della figura intera sono ricalcolate dalla pipeline. Figura intera invariata (1024×2048).
- **Inquadrature**: `rasterFrame("bust")` è una cornice fissa larga 1024 centrata sull'asse del viso: **la testa ha la
  stessa dimensione a schermo** (prima la cornice era larga quanto la tela: a 1536 la testa sarebbe apparsa a 2/3).
  Il volto è il ritaglio centrale del busto (`rasterViewCrop("face")` = [256, 0, 1024, 1536]), non una terza tela:
  l'adapter non cambia (legge tela, ancore e riquadri dal motore; nessuna costante 1024 nel codice dell'adapter,
  verificato con una ricerca). Nei test del kit le due costanti 1024×1536 sono ora lette da `plan.canvas`.
- **Piano raster**: `RasterPlanLayer.transform` (solo gruppo testa V5) porta l'affine fino al renderer: Skia
  `canvas.concat(toMatrix3(transform))` prima di `drawImageRect`. L'adapter la passava già (`AvatarLayerV5`).
- **Memoria**: `createDecodeCache(decoder, { device: "low" | "default" })` = 48 / 96 MB; statistiche `peakBytes`,
  `decodes`. Nuovo file del kit **`.src/avatar-memory.ts`** → `packages/avatar-engine/src/avatar-memory.ts`:
  `createSkiaDecodeCache(Skia, load, device)` (un solo punto di decodifica, `dispose()` una volta),
  `loadLook(...)` (decodifica solo il look a schermo, al tier di `chooseTier`; restituisce i vicini da scaricare in md,
  al massimo 2 per lato, e le copie md di riserva), `drawPlanLayer(...)`. Skia è passato come parametro: il pacchetto
  non acquisisce dipendenze native. **Stato:** typecheck `strict` contro il motore di questo ramo e prova in Node con un
  Skia finto (verified); mai eseguito con Skia vero né su un telefono (implemented-untested).
- **Look tipico maschile, decodificato (tier pieno):** 10,9 MB oggi; 14,0–15,7 MB su 1536 senza ritaglio; 10,9 MB
  (arte attuale spostata) / ≈ 11,7 MB (arte larga stimata) con il ritaglio. Il budget di un look resta 16 MB.
- **Da fare nell'app:** reimportare il motore da questo ramo, copiare `avatar-memory.ts`, sostituire `useImage` per
  livello in `AvatarLayersSkia.tsx` con le SkImage della cache (altrimenti la memoria si raddoppia), scegliere la classe
  del telefono (`low` sotto una soglia di RAM da misurare). `app-patch.diff` ora contiene `avatar-memory.ts` (rigenerato
  il 2026-12-08, typecheck nel pacchetto `@evolv/avatar-engine` dell'app: verified); il cablaggio della cache in
  `AvatarLayersSkia.tsx` e la classe del telefono restano da fare (l'app non dipende ancora da Skia).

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
| `.src/rn/AvatarLayers.tsx` | `apps/mobile/src/components/avatar/AvatarLayers.tsx` (app version + `breathLift` + V5 `transform`) | implemented-untested (tsc only; fixed for `noUncheckedIndexedAccess` on 2026-12-08) |
| `.src/rn/AvatarEditorV4.tsx` | `apps/mobile/src/components/avatar/AvatarEditorV4.tsx` | implemented-untested (tsc only) |
| `.src/rn/AvatarLayersSkia.tsx` | not applied (needs `@shopify/react-native-skia`, not a dependency of the app) | implemented-untested (never type-checked: no Skia types) |
| `.src/avatar-memory.ts` | `packages/avatar-engine/src/avatar-memory.ts` (not re-exported by `index.ts`) | verified: app package typecheck (`tsconfig.json`) against the vendored engine at 358b4a5; Node smoke with a fake Skia in the landing; implemented-untested with real Skia / on device |
| `app-patch.diff` | the change set above on f20edca after `import-engine --ref 358b4a5`, excluding `vendor/` (10 files, incl. regenerated `bundledAssets.ts`) | verified: `git apply --check` clean on a fresh f20edca + import; regenerating there gives the same bytes |

`.src/` is a dot-folder on purpose: the landing's root `tsc` (`**/*.ts`) skips dot-folders, and these files import
`@evolv/contracts`, `react-native` and the app's `vendor/`, which do not resolve in the landing.

## Steps

```
# in evolv-app, on a new branch from integration/redesign-v2 (verified at f20edca)
node packages/avatar-engine/scripts/import-engine.mjs --from <evolv-landing checkout> --ref 358b4a5
git apply <evolv-landing>/integration/evolv-app/app-patch.diff
node apps/mobile/scripts/gen-avatar-assets.cjs                           # 56 assets (patch already contains the result)
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

On a loaded machine `tests/vendor.test.ts` can hit vitest's 10 s hook timeout while files run in parallel (all tests
still pass): re-run it alone, or the package suite with `npx vitest run --dir tests --no-file-parallelism`.

`--ref 358b4a5` is the landing commit verified with this exact procedure on 2026-12-08 (head of
`claude/evolv-avatar-engine-bust1536`: V5 + wide bust + V5 calibrated BUILDS; the commit that regenerated this kit touches only
`integration/**`). Any later commit that touches the vendored `src/avatar-engine/**`, `public/avatar/raster/**` or
`tests/avatar-engine.test.ts` must be re-verified. The previous V4 patch was verified with `--ref 1f3001b` (results kept
below for reference). Then wire `AvatarEditorV4` into the Avatar creation screen (see FABLE_PROMPT.md).

## Risultati V5 + busto 1536 su una copia di prova di evolv-app f20edca (verified, 2026-12-08)

Copia di prova: clone locale di evolv-app con `integration/redesign-v2` = f20edca (nessun commit successivo su quel
ramo); il repository dell'app non è stato toccato. `npm ci --ignore-scripts` (643 pacchetti), Node 22. La macchina era
carica (un batch di generazione immagini, load average ~9 su 4 core): i timeout sotto sono di carico, non del kit.

Riverifica a `358b4a5` (stesso giorno, BUILDS V5 calibrate; il cambiamento è solo in `vendor/`): import 84 file
(44 cambiati), typecheck dei due pacchetti **pass**, `@evolv/avatar-engine` **151 passati, 7 saltati, 0 falliti** (exit 0,
in parallelo), `@evolv/mobile` **61/61**, 56 asset; `app-patch.diff` rigenerato **identico byte per byte** e
`git apply --check` pulito su un secondo checkout fresco. I punti sotto sono della prima verifica (a `68bee0e`).

- `import-engine.mjs --ref 358b4a5`: **84 file** (44 cambiati rispetto allo snapshot c28e168 di f20edca).
  `--check` dopo l'import: identico.
- vecchio `app-patch.diff` (V4) applicato, poi copiati sopra i file di `.src/`: `adapter-v04.ts`, `editor-port.ts`,
  `tests/adapter-v04.test.ts`, `rn/AvatarLayers.tsx` (diversi dal V4), `avatar-memory.ts` (nuovo); `public-entry.test.ts`,
  `AvatarEditorV4.tsx`, `useAvatarCustomizer.tsx`, `customizer-state.test.ts`, `state.ts` già identici.
- `node apps/mobile/scripts/gen-avatar-assets.cjs`: **56 asset** (come V4: il manifest pubblicato non ha né corpi/teste
  V5 né il busto 1536).
- `npm run typecheck -w @evolv/avatar-engine` (tsconfig, strict, consumer probe): **pass**, al primo colpo.
- `npm test -w @evolv/avatar-engine`: 4 file, **158 test: 151 passati, 7 saltati, 0 falliti**, ma exit 1 (due volte):
  `tests/vendor.test.ts` segnala `HookTimeoutError` (hook `afterAll` che cancella la cartella temporanea, limite 10 s) con
  i file in parallelo sulla macchina carica. Da solo con i timeout predefiniti: 9 passati, 1 saltato. Suite intera in
  serie (`npx vitest run --dir tests --no-file-parallelism` nel pacchetto): **4/4 file, 151 passati, 7 saltati, exit 0**.
- `npm run typecheck -w @evolv/mobile`: **falliva** con 10 errori (TS2345 / TS18048) in `AvatarLayers.tsx`: la
  scomposizione dell'affine V5 destrutturava un `readonly number[]` e l'app ha `noUncheckedIndexedAccess`. Corretto nel kit
  (`.src/rn/AvatarLayers.tsx`: tipo tupla `Affine` a 6 numeri; stessa correzione in `.src/rn/AvatarLayersSkia.tsx`, che
  non è compilato qui). Dopo la correzione: **pass**.
- `npm test -w @evolv/mobile`: 10 file, **61/61** (due esecuzioni). Una prima esecuzione: 60/61, timeout in un test della
  modalità demo locale (`src/demo/*`, `seedTestDemo`), non legato all'avatar; passato nelle esecuzioni successive.
- `app-patch.diff` (10 file: `bundledAssets.ts`, `AvatarEditorV4.tsx`, `AvatarLayers.tsx`, `adapter-v04.ts`,
  `avatar-memory.ts`, `editor-port.ts`, `index.ts`, `public.d.ts`, `tests/adapter-v04.test.ts`,
  `tests/public-entry.test.ts`): `git apply --check` pulito su un secondo checkout fresco di f20edca dopo l'import, e
  rigenerato lì è identico byte per byte.

**Non verificato** (implemented-untested): nessun dispositivo né simulatore, niente Hermes né Metro (risoluzione delle
estensioni `.ts` in `vendor/` e di `@evolv/avatar-engine/assets/*`), nessun rendering; Skia vero mai usato (l'app non
dipende da `@shopify/react-native-skia`: `AvatarLayersSkia.tsx` non è applicato né controllato, `avatar-memory.ts` è
controllato solo contro i suoi tipi strutturali `SkiaLike`); il transform V5 e il busto 1536 non sono esercitati dai
dati reali dell'app (manifest pubblicato senza corpi/teste V5, busto ancora 1024×1536), solo dai test della landing.

## Results on a scratch copy of evolv-app f20edca (V4, `--ref 1f3001b`, verified, 2026-12-07; superseded by the above)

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
