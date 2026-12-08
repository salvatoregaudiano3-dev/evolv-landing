# EVOLV — Porting dell'avatar in React Native (`evolv-app`)

_Branch `claude/evolv-avatar-25d-v03` · dicembre 2026 · guida per chi costruirà l'app in un repository separato_

Legenda: **[Verificato]** = provato in questo repository (Node 22, TypeScript 5.9). **[Non verificato]** = dedotto dalla documentazione o dall'esperienza, da provare su device. In questo ambiente non è possibile eseguire React Native né Skia: **nessuna riga di questo documento che riguarda Skia, Hermes, Metro o un telefono è stata eseguita**.

## 1. In sintesi
- Il motore `src/avatar-engine/` è TypeScript puro: niente DOM, React, Next.js, Node, alias `@/` o funzioni del bundler. **[Verificato]** con un typecheck dedicato senza librerie DOM e con un test che importa ed esegue ogni modulo con le globali del browser intercettate (§2).
- Il motore ora espone anche **contratti indipendenti dal renderer** (`contracts.ts`) e **funzioni pure che producono piani di disegno** (`render-plan.ts`): lista di path con paint normalizzati, clip e matrici numeriche per rig (vettoriale), livelli immagine con box, tier, asset risolto e costo in memoria (raster), resolver degli asset, orologio dell'animazione, cache di decodifica limitata. Un renderer Skia deve solo disegnare questi piani (§3).
- Nell'app si copia (o si installa come pacchetto) la cartella del motore; si riscrivono solo i renderer (`AvatarSvg.tsx`, `RasterAvatar.tsx`), la cache immagini (`rasterCache.ts`) e il configuratore (§4).

## 2. Audit di portabilità
Comandi: `npm run typecheck:engine` (`tsconfig.engine.json`: `lib: ["ES2022"]`, `types: []`, solo `src/avatar-engine/**`, più `verbatimModuleSyntax` ed `erasableSyntaxOnly`, così il codice resta compatibile con lo stripping dei tipi di Node e di Babel) e `tests/avatar-portability.test.ts`.

| Controllo | Esito |
|---|---|
| `window`, `document`, `localStorage`, `navigator`, `performance`, `fetch`, `requestAnimationFrame`, `Image`, `matchMedia`, `IntersectionObserver`… letti o scritti durante import ed esecuzione (compose, SVG, raster, piani, cache) | Nessuno **[Verificato]**: getter-trappola su `globalThis`; una sonda di controllo che usa `performance` e `window` viene invece segnalata |
| Identificatori di piattaforma nel codice (commenti esclusi): DOM, `process`, `Buffer`, `require`, timer, `globalThis` | Nessuno **[Verificato]** |
| Import | Solo relativi con estensione `.ts`; nessun pacchetto esterno, nessun `@/`, nessun `node:` **[Verificato]** |
| Direttive React (`"use client"`) | Nessuna **[Verificato]** |
| Typecheck senza DOM e senza `@types/node` | Passa **[Verificato]**; una sonda con `window`, `process`, `requestAnimationFrame` fallisce come atteso |

Punti di attenzione trovati (nessuno è una dipendenza dal DOM):
1. `src/avatar-engine/index.ts:7` (prima di questa modifica) usava `export type * from "./types.ts"` (sintassi TS 5.0). Sostituito con un elenco esplicito, perché transform Babel/Metro meno recenti potrebbero non accettarlo **[Non verificato]**; un test controlla che l'elenco resti completo.
2. `index.ts` non esportava `RASTER_MANIFEST`: ora sì (serve all'app per tier, miniature e fingerprint).
3. Import con estensione `.ts` in tutto il motore: nell'app servono `allowImportingTsExtensions: true` (con `noEmit`) nel `tsconfig` e un Metro che risolva il percorso esplicito **[Non verificato]**: Metro con `sourceExts` che include `ts` dovrebbe accettarlo, ma va provato al primo avvio (§6, passo 2). Alternativa: pubblicare il motore come pacchetto già compilato (§5).
4. `src/avatar-engine/raster.ts:84,92` e `raster-manifest.ts`: gli `src` sono URL web assoluti (`/avatar/raster/m/bust_base.webp`) e `raster.ts:129` (`rasterTier`) presume la cartella `md/` accanto al file. Non vanno cambiati: nell'app gli `src` diventano **chiavi** che un `AssetResolver` traduce in `require()` o URL CDN (§3.3).
5. `src/avatar-engine/animation.ts:82` (`rigTransforms`) restituisce stringhe di trasformazione SVG. Non serve cambiarlo: `rigMatrices()` in `render-plan.ts` dà le stesse trasformazioni come matrici numeriche (test di equivalenza a 1e-6 su 5 rig, 2 generi, 5 istanti).
6. `src/avatar-engine/raster.ts:13` importa `LAYER_ORDER` da `compose.ts`: un'app che usa solo il raster trascina comunque nel bundle tutto il motore vettoriale (`parts/`, circa 1.300 righe). Accettabile; se servisse, spostare `LAYER_ORDER` in un modulo senza dipendenze (diff proposto nel report, non applicato perché i file non sono di questo agente).
7. `src/avatar-engine/raster.ts:123` `RASTER_DECODED_BYTES` presume livelli a tela intera. Con i box di ritaglio (in arrivo nel manifest) il costo reale è per box: usare `decodedBytes(box, tier)` di `render-plan.ts`. Busto 1536×1536 (dic. 2026): la tela del busto si legge dal manifest (`bustCanvasOf`), le basi sono ritagliate al contenuto (`box` della vista) e la cache ha budget per classe di telefono: vedi `AVATAR_ENGINE_BUST1536.md`.
8. `config.ts:182` e `raster.ts:170` usano `Math.random` come default: disponibile ovunque; nei test passare un generatore deterministico.
9. Funzionalità ES usate: `Array.prototype.flat/flatMap`, `Set`, `Math.imul`, `padStart`, spread. Hermes le supporta secondo la documentazione **[Non verificato su device]**.

## 3. Contratti e piani (nuovi file)
`src/avatar-engine/contracts.ts` contiene solo tipi (più `CONTRACT_VERSION = 1`). I tipi del motore sono **importati**, mai copiati: se `RasterLayer` riceve i box di ritaglio, il compilatore propaga il cambiamento. `src/avatar-engine/render-plan.ts` contiene le funzioni pure che li producono. Tutto è esportato da `index.ts`.

| Contratto | Producer | Uso nel renderer |
|---|---|---|
| `AvatarDocument`, `AvatarCodec` | `avatarCodec` (= `toJSON`/`fromJSON`), `roundTrip()` | Salvare e leggere l'avatar (AsyncStorage/MMKV/backend) senza mai fare `JSON.parse` a mano |
| `Mat2D` `[a,b,c,d,e,f]` | `multiply`, `translate`, `scale`, `rotate`, `about`, `chain`, `applyMat`, `toMatrix3` | Matrici per Skia (`toMatrix3` dà la forma 3×3 riga per riga) |
| `VectorPlan` | `vectorPlan(model)` | Paint deduplicati (`solid`, `linear`, `radial` con `matrix` locale per la caduta ellittica e stop già in `rgba()`), clip per id, layer → run di clip → path (`d`, indici `fill`/`stroke`, `strokeWidth`, `opacity`), matrici del rig a riposo |
| rig | `rigMatrices(model, pose)`, `rasterRigMatrices(canvas, pose)` | Matrice per rig (`root`, `upper`, `head`, `lidL`, `lidR`) a ogni fotogramma |
| inquadratura | `parseViewBox(frame(...))`, `fitViewBox(box, w, h)` | Equivalente di `viewBox` + `preserveAspectRatio="xMidYMid meet"` |
| `RasterPlan` | `rasterRenderPlan(composeRaster(...), tier, resolver)` | Livelli in ordine: `src` (chiave), `asset` risolto, `box` in pixel della tela piena, `rig`, `decodedBytes`; totale `decodedBytes` |
| `AssetResolver`, `ResolvedAsset` | `urlResolver(base)`, `mapResolver(table)`, `chainResolvers(...)` | `src` del manifest → `{ module: require(...) }` o `{ uri }`; un `src` sconosciuto fa fallire il piano (errore esplicito) |
| `AnimationClock`, `PoseSampler` | `manualClock()`, `msClock(fn)`, `clipSampler(id, { reducedMotion })` | Tempo in secondi; clip "planned" e riduzione del movimento danno la posa di riposo |
| `ImageDecoder<T>`, `DecodeCache<T>` | `createDecodeCache(decoder, { maxBytes, maxEntries })` | LRU per byte e per voci; i livelli a schermo (`pin`) non escono mai; decodifiche fallite non restano in cache; `release()` chiamato una sola volta, anche per un'immagine arrivata dopo l'espulsione |
| `LoadPlan` | `rasterPlan()` (già esistente) | `now` da decodificare prima dello scambio, `soon` da scaricare soltanto |
| sync | `manifestFingerprint()` | Hash FNV-1a del manifest, per il test di allineamento tra repository (§5) |

Misure indicative **[Verificato, Node 22 su questa macchina, non su telefono]**: avatar maschile `lod: high` = 17 layer, 936 path, 31 run (8 con clip), 109 paint (69 gradienti, 40 radiali ellittici), 6 clip, 65 KB di stringhe path; `lod: low` = 374 path; femminile 380 path. `compose()` ~1,6 ms, `vectorPlan()` ~0,4 ms. Nessun path ha insieme `fill` e `stroke`, quindi l'`opacity` per path ha lo stesso significato in SVG e in Skia.

## 4. Cosa copiare in `evolv-app`
```
evolv-app/
  packages/avatar-engine/          ← copia 1:1 di src/avatar-engine/ (oppure pacchetto, §5)
    ENGINE_SOURCE.json             ← commit di origine + fingerprint del manifest + CONTRACT_VERSION
  assets/avatar/raster/{m,f}/…     ← stessi file e stessi percorsi di public/avatar/raster/
  src/avatar/
    assets.generated.ts            ← tabella src → require(), generata da uno script
    resolver.ts                    ← chainResolvers(mapResolver(bundled), urlResolver(CDN))
    SkiaVectorAvatar.tsx           ← riscritto (§7)
    SkiaRasterAvatar.tsx           ← riscritto (§7)
    imageCache.ts                  ← createDecodeCache + decoder Skia
    useAvatarClock.ts              ← orologio Reanimated
    storage.ts                     ← avatarCodec + MMKV/AsyncStorage
  tests/engine-sync.test.ts        ← checksum (§5)
```

| File del landing | Nell'app |
|---|---|
| `src/avatar-engine/**` (catalog, config, geometry, parts, compose, animation, svg, raster, raster-manifest, contracts, render-plan, index) | **Così com'è** |
| `tests/avatar-engine.test.ts`, `tests/avatar-portability.test.ts` | Copiabili (girano in Node; i test che leggono `public/` vanno adattati al percorso `assets/`) |
| `src/components/avatar/AvatarSvg.tsx` | **Da riscrivere** (DOM SVG, `requestAnimationFrame`, `IntersectionObserver`) |
| `src/components/avatar/RasterAvatar.tsx` | **Da riscrivere** (SVG `<image>`, Web Animations API) |
| `src/components/avatar/rasterCache.ts` | **Da riscrivere** come decoder Skia + `createDecodeCache` (oggi usa `HTMLImageElement.decode`, `<link rel=prefetch>`, `requestIdleCallback`) |
| `src/components/avatar/Customizer.tsx` | **Da riscrivere** (UI web, `localStorage`, URL `?studio=dev`); la logica (publicOptions, randomPublic, masterLook, switchGender) è nel motore |
| `scripts/avatar/*` (pipeline Python) | Restano nel landing: l'app riceve solo i file prodotti |

## 5. Versioni e sincronizzazione dei due repository
Tre versioni distinte, tutte già nel codice:
- **schema dell'avatar** `SCHEMA = "evolv.avatar"`, `VERSION = 1` (`config.ts`): il JSON salvato. `fromJSON` rifiuta versioni future, `sanitize` ripara le vecchie. Un cambio incompatibile richiede `VERSION + 1` e una migrazione in `sanitize`.
- **manifest raster** `RASTER_MANIFEST.version` + `manifestFingerprint()`: cambia a ogni asset aggiunto o rigenerato.
- **contratti** `CONTRACT_VERSION` (`contracts.ts`): cambia solo se cambia la forma dei piani.

Raccomandazione (in ordine):
1. **Subito: copia con checksum.** Uno script nell'app (`sync-engine`) copia `src/avatar-engine/` e `public/avatar/raster/` da un commit preciso del landing e scrive `ENGINE_SOURCE.json` con commit, `sha256` di ogni file del motore, `manifestFingerprint()` e `CONTRACT_VERSION`. Il test `engine-sync.test.ts` ricalcola gli hash e fallisce se qualcuno modifica il motore dentro l'app o se il manifest non corrisponde agli asset presenti (ogni `src` di `rasterSources()` e la sua copia `md/` devono esistere in `assets/`). Il motore si modifica **solo nel landing**.
2. **Quando i rilasci si fanno frequenti: pacchetto.** Pubblicare `@evolv/avatar-engine` (ad es. registro privato GitHub Packages; verificare i limiti gratuiti del piano al momento) compilato in JS ESM + `.d.ts`; questo elimina anche il rischio degli import `.ts` in Metro. Gli asset seguono il proprio versionamento (CDN con cartella per versione del manifest, es. `…/raster/v{version}/`), con le master incluse nel bundle dell'app per il primo avvio offline.
3. Le parti scaricabili dopo l'installazione richiedono che l'app accetti un manifest più recente del proprio codice: possibile perché `RasterManifest` è puro dato, purché `CONTRACT_VERSION` coincida.

## 6. Migrazione passo per passo
1. Creare l'app Expo (TypeScript) con `@shopify/react-native-skia` e `react-native-reanimated` (versioni compatibili con l'SDK Expo scelto; verificare la tabella di compatibilità al momento).
2. Copiare il motore (§4) e lanciare in Node i due test copiati. Poi un import di prova in Metro (`import { compose, DEFAULTS } from "…/avatar-engine/index.ts"`) e un `console.log(compose(DEFAULTS.m).layers.length)` su device: prova gli import `.ts`, la sintassi e Hermes. Se Metro rifiuta, passare subito al pacchetto compilato (§5.2).
3. Generare `assets.generated.ts` dal manifest (master, parti, basi sostitutive, tier `md`), costruire il resolver e verificare con `rasterRenderPlan` che ogni `src` sia risolto (errore esplicito altrimenti).
4. `SkiaRasterAvatar` statico (nessuna animazione), solo master: confronto visivo con il landing a parità di inquadratura (`rasterFrame` + `fitViewBox`).
5. Aggiungere parti e basi sostitutive (`top: tank`), la cache (`createDecodeCache` con `pin` dei livelli a schermo) e lo scambio dei livelli solo a decodifica finita.
6. Respiro con Reanimated (`rasterRigMatrices`).
7. `SkiaVectorAvatar` statico da `vectorPlan`, poi animato con `rigMatrices`.
8. Configuratore nativo con le stesse funzioni del motore (`publicOptions`, `randomPublic`, `masterLook`, `switchGender`) e salvataggio con `avatarCodec`.
9. Test su device (§9).

## 7. Mappatura su `@shopify/react-native-skia` (studio, **non eseguito**)
API citate secondo la documentazione di react-native-skia 1.x/2.x; nomi e firme vanno ricontrollati sulla versione installata.

| Elemento del piano | Skia | Note e rischi |
|---|---|---|
| `PlanPath.d` | `Skia.Path.MakeFromSVGString(d)` (restituisce `SkPath` o `null`) | Creare le `SkPath` una volta per configurazione (`useMemo` su `JSON.stringify(config)` + `lod`), mai a ogni fotogramma. Il motore emette solo `M L C Q A Z` con numeri a 1 decimale; gli archi `A` (ellissi di `ellipse()`) sono supportati dal parser SVG di Skia **[Non verificato]**. 936 path in `lod: high`: per le liste usare `lod: "low"` o le miniature raster |
| `fill` / `stroke` | `<Path path color style="fill">` oppure `style="stroke" strokeWidth strokeCap="round" strokeJoin="round"` | Oggi nessun path ha sia fill sia stroke; se capitasse: due `<Path>` o figli `<Paint>` |
| `opacity` | prop `opacity` di `<Path>` | Equivale all'`opacity` SVG finché fill e stroke non coesistono |
| `solid` | `color="#RRGGBB"` | |
| `linear` | figlio `<LinearGradient start={vec(x1,y1)} end={vec(x2,y2)} colors positions />` | Coordinate in spazio utente, come `gradientUnits="userSpaceOnUse"`. `colors` = `stops[].rgba`, `positions` = `stops[].offset` |
| `radial` | figlio `<RadialGradient c={vec(cx,cy)} r colors positions />` + matrice locale `matrix` | Le props di trasformazione dello shader (`matrix`/`transform`) vanno verificate **[Non verificato]**. Ripiego: disegnare la forma dentro un `<Group matrix={radial.matrix}>` con il path trasformato dall'inversa (`path.transform(inv)`), così il gradiente circolare diventa ellittico. 40 radiali su 69 gradienti sono ellittici: il rischio è visibile (luci del viso) |
| `PlanRun.clip` | `<Group clip={clipPath}>` attorno ai path del run, dentro il gruppo del rig | Il clip SVG del motore è nello spazio del layer (`clipPathUnits="userSpaceOnUse"` dentro il gruppo trasformato): in Skia il `Group clip` va annidato **dentro** il `Group` con la matrice del rig, non fuori. Antialias del clip da confrontare visivamente **[Non verificato]**. 8 run con clip per avatar (il raggruppamento in run evita un clip per path) |
| `layer.rig` → `rigMatrices` | `<Group matrix={…}>` | `toMatrix3(m)` dà i 9 valori; creazione di `SkMatrix` da array e uso di shared value di Reanimated come prop: supportati nelle versioni recenti secondo la documentazione **[Non verificato]** |
| animazione | `useFrameCallback` / `useDerivedValue` di Reanimated | Le funzioni del motore (`samplePose`, `rigMatrices`) **non sono worklet**: chiamarle sul thread UI fallisce. Opzioni: (a) calcolare sul thread JS a 30 Hz e scrivere le 5 matrici in shared value (semplice, rischio di scatti se il thread JS è occupato); (b) una copia worklet nell'app dei ~40 righe di canali + rig, con un test di parità contro `samplePose`/`rigMatrices` del motore a molti istanti. Consigliato (b) per il vettoriale; per il raster basta una riga (`rasterRigMatrices`: scala verticale con perno in basso al centro) |
| `RasterPlanLayer` | `const img = useImage(asset.module ?? asset.uri)`; `<Image image={img} x={box.x} y={box.y} width={box.w} height={box.h} fit="fill" />` | `box` è sempre in pixel della tela piena, anche per il tier `md`: Skia scala il bitmap più piccolo nel box. Con i box di ritaglio basta passare il box: nessun offset da calcolare. Decodifica WebP inclusa in Skia **[Non verificato]** |
| inquadratura | `<Group matrix={fitViewBox(parseViewBox(rasterFrame("bust", g)), W, H)}>` attorno a tutto | Equivale a `xMidYMid meet` |
| cache | `ImageDecoder<SkImage>`: `decode` = dati del file → `Skia.Image.MakeImageFromEncoded(Skia.Data…)`; `release` = `image.dispose()` | Con `useImage` la vita del bitmap è gestita dall'hook; con la cache propria serve `dispose()` esplicito **[Non verificato]** |
| fallback rapido | `Skia.SVG.MakeFromString(toSvgString(...))` + `<ImageSVG>` | Utile per un primo prototipo statico; il modulo SVG di Skia copre un sottoinsieme (clipPath, gradienti con `gradientTransform` da verificare) **[Non verificato]** |

### Atlas o immagini separate
- Livelli 1024 × 1536: **immagini separate**, una per livello. Un atlas di più livelli supererebbe presto la dimensione massima di texture dei telefoni (4096 o 8192 px per lato a seconda del GPU) e obbligherebbe a decodificare tutto insieme, contro il principio del landing (si decodifica solo ciò che si vede).
- Miniature 288 × 288: candidabili a un atlas (`<Atlas>` di Skia, 14 × 14 per texture 4096²) solo se una griglia le mostra a centinaia; con 30–50 opzioni per categoria bastano `Image` di RN/`expo-image` fuori da Skia.
- `Vertices` (mesh) resta il percorso per deformare i livelli raster (testa, blink), ma richiede livelli separati che le master oggi non hanno.

### Budget di memoria su device [stime, Non verificato]
- Decodificato RGBA: `full` 1024 × 1536 = 6,0 MiB (6,29 MB); `md` 768 × 1152 = 3,4 MiB. Su GPU il bitmap viene caricato come texture: contare fino a circa **2×** (copia CPU + texture) finché non si misura il contrario.
- Avatar raster tipico: base + capelli + barba + top = 4 livelli = 24 MiB `full` (fino a ~48 MiB col raddoppio). Con i box di ritaglio, capelli/barba/accessori costano una frazione (stima del landing: -60/-80 %).
- Tier: `chooseTier(larghezzaStage × PixelRatio, larghezzaViewBox)`. Un iPhone a DPR 3 con stage di 390 pt sul busto chiede `full`; per liste, anteprime e schermi piccoli usare `md`.
- Cache: `createDecodeCache(decoder, { maxBytes: 48 * 2**20, maxEntries: 8 })` come punto di partenza, `pin()` sui livelli disegnati; ridurre su Android di fascia bassa (misurare con Xcode Instruments e Android Studio Profiler).

### Pseudo-codice del renderer (non compilato, non eseguito)
```tsx
// SkiaRasterAvatar — pseudo-codice
const plan = useMemo(() => rasterRenderPlan(composeRaster(cfg, DEFAULTS[cfg.gender]), tier, resolver), [cfgKey, tier]);
const images = useDecodedLayers(plan.layers, cache);           // cache.pin(plan.layers.map(l => l.src)); swap solo quando tutti pronti
const fit = fitViewBox(parseViewBox(rasterFrame("bust", cfg.gender)), W, H);
const t = useClock();                                         // shared value in secondi
const upper = useDerivedValue(() => {                         // worklet: copia locale della formula di rasterRigMatrices
  const s = 1 + 0.006 * 0.7 * (1 - Math.cos(t.value * 2 * Math.PI / 4.3)) / 2;
  return matrix3AboutY(plan.canvas.w / 2, plan.canvas.h, 1, s);
});
<Canvas style={{ width: W, height: H }}>
  <Group matrix={toSkMatrix(fit)}>
    <Group matrix={upper}>
      {plan.layers.map((l, i) => images[i] && <Image key={l.src} image={images[i]} x={l.box.x} y={l.box.y} width={l.box.w} height={l.box.h} fit="fill" />)}
    </Group>
  </Group>
</Canvas>

// SkiaVectorAvatar — pseudo-codice
const plan = useMemo(() => vectorPlan(compose(cfg, { lod })), [cfgKey, lod]);
const paths = useMemo(() => plan.layers.map(l => l.runs.map(r => r.paths.map(p => Skia.Path.MakeFromSVGString(p.d)))), [plan]);
const clips = useMemo(() => mapValues(plan.clips, d => Skia.Path.MakeFromSVGString(d)), [plan]);
const rig = useRigMatrices(model, clock);                     // 5 shared value: root, upper, head, lidL, lidR
<Group matrix={toSkMatrix(fitViewBox(parseViewBox(frame(view, g)), W, H))}>
  {plan.layers.map((layer, li) => (
    <Group key={layer.id} matrix={rig[layer.rig]}>
      {layer.runs.map((run, ri) => (
        <Group key={ri} clip={run.clip ? clips[run.clip] : undefined}>
          {run.paths.map((p, pi) => <PlanPathNode key={pi} path={paths[li][ri][pi]} p={p} paints={plan.paints} />)}
        </Group>
      ))}
    </Group>
  ))}
</Group>
// PlanPathNode: <Path path opacity={p.opacity} style={p.fill !== undefined ? "fill" : "stroke"} strokeWidth={p.strokeWidth} strokeCap="round" strokeJoin="round">{shader(paints[p.fill ?? p.stroke])}</Path>
// shader(solid) → prop color; linear → <LinearGradient …/>; radial → <RadialGradient … /> con matrix locale (o ripiego §7)
```

## 8. Rischi principali
| Rischio | Impatto | Mitigazione |
|---|---|---|
| Import `.ts` o sintassi TS rifiutati da Metro/Babel | Il motore non compila nell'app | Prova al passo 2; pacchetto compilato (§5.2) |
| Matrice locale dei gradienti radiali non supportata come previsto | Luci del viso circolari invece che ellittiche | Ripiego con path trasformato dall'inversa (§7) |
| Funzioni del motore non worklet | Animazione sul thread JS, possibili scatti | Copia worklet con test di parità |
| Memoria dei livelli raster (texture GPU) | Crash per memoria su Android di fascia bassa | Tier `md`, box di ritaglio, `maxBytes` della cache, `dispose()` |
| 936 path in `lod: high` per avatar | Costo di disegno con più avatar a schermo | Un solo avatar `high` per schermata, `low` o miniature raster nelle liste; misurare su device |
| Manifest e asset non allineati tra repository | Livelli mancanti | Resolver che fallisce in modo esplicito + test di checksum (§5) |

## 9. Piano di test su device
1. **Parità visiva**: per ogni combinazione pubblica (master × capelli × barba × top) e per 20 configurazioni vettoriali con seme fisso, screenshot Skia (`makeImageSnapshot`) a 1024 px confrontato con il PNG del landing (Playwright sullo stesso `toSvgString`/`composeRaster`). Soglia proposta: differenza media < 2 % per canale, ispezione manuale delle mappe di differenza.
2. **Prestazioni**: idle 60 FPS su iPhone 12 e su un Android di fascia media (es. Pixel 6a) con un avatar vettoriale `high` e uno raster `full`; tempo di primo disegno; durata di `compose` + creazione delle `SkPath` al cambio di opzione (obiettivo < 16 ms).
3. **Memoria**: Instruments (iOS) e Profiler (Android) aprendo il configuratore, sfogliando tutte le categorie e cambiando genere 20 volte: la memoria deve stabilizzarsi (nessuna crescita lineare), `stats()` della cache sotto `maxBytes` salvo i livelli fissati.
4. **Animazione**: blink e respiro a confronto con il web (stesso `t`); riduzione del movimento del sistema → posa di riposo.
5. **Dati**: un JSON salvato dal landing si apre nell'app e viceversa (`avatarCodec`), compresi file con id sconosciuti (avvisi di `sanitize`).
6. **Offline**: primo avvio senza rete con le sole master incluse; le parti non incluse mostrano `missing`/segnaposto, mai un livello sbagliato.

## 10. Cosa non è stato verificato
- Nessuna esecuzione di React Native, Expo, Metro, Hermes, Reanimated o Skia: tutte le righe della §7 sono uno studio sulla documentazione.
- Le misure di tempo della §3 vengono da Node su questa macchina, non da un telefono.
- Il raddoppio della memoria CPU + GPU è un'ipotesi prudente, non una misura.
- I box di ritaglio dei livelli raster sono in sviluppo in un altro ramo: `rasterRenderPlan` li riceve già da `RasterLayer` (`x/y/w/h`), ma il test copre i box a tela intera e un box sintetico, non i file ritagliati reali.

## 11. Stato reale dell'integrazione con `evolv-app` (aggiornamento, dicembre 2026)

Le sezioni 4–6 descrivono il piano originale (copia 1:1 del motore). L'app ha invece scelto un pacchetto
`packages/avatar-engine` con `vendor/` (snapshot verbatim importato da `scripts/import-engine.mjs`), una porta stabile
(`AvatarEnginePort`, `src/port.ts`) e un adapter per versione del motore, verificato da una suite di conformità.
Il kit per la versione attuale del motore (manifest raster v3: livelli ritagliati, tier, split per genere, vista full,
overlay occhi chiusi) è in **`integration/evolv-app/`** (README in inglese per la sessione dell'app):

- `.src/adapter-v04.ts`: adapter per la porta. **[Verificato]** su una copia temporanea di evolv-app (5105071, ri-verificato col motore 74d55a9):
  suite di conformità dell'app 4 esecuzioni × 26 controlli (motore reale con controllo dei file su disco + tre
  manifest sintetici: full + blink, split per genere, senza prototipo vettoriale), 112 test passati e 4 saltati;
  dimensioni di ogni asset confrontate con l'header WebP reale. L'adapter v03 dell'app, con il nuovo snapshot,
  fallisce 3 test su 38 (dimensioni in pixel dei livelli ritagliati; regole di occlusione non applicate).
- `state.ts`: stato di personalizzazione senza framework (storage iniettato tipo AsyncStorage, undo, dirty,
  migrazioni, un look per genere). **[Verificato]** con `node --test` qui (motore reale) e con vitest + tsc nell'app.
- `.src/rn/AvatarLayers.tsx` (RN `Image` + crossfade), `.src/rn/AvatarLayersSkia.tsx`, `.src/rn/useAvatarCustomizer.tsx`:
  **[Non verificato su device]**, solo typecheck (react-native 0.88, @shopify/react-native-skia 2.14.0). Skia non serve
  per una pila statica di immagini; serve per animazione per rig sul thread UI, tinte/maschere sul raster, snapshot.
- `app-patch.diff`: tutte le modifiche da applicare all'app (senza `vendor/`), import con `--ref 74d55a9`, applicare con `git apply`.
- Richieste di contratto (loader del manifest split, overlay nel piano, viste per genere, stato di evoluzione,
  transizioni, pose per rig): elencate nel README; i contratti dell'app non sono stati toccati.

## 12. Editor V4 nell'app (aggiornamento V4-D, dicembre 2026)

- Problema (test del proprietario su iPhone): l'editor dell'app mostra molte opzioni PLANNED selezionabili che non
  cambiano nulla. Soluzione: l'editor si guida **solo** dal modello editor V4 del motore (`editor-model.ts`): opzioni
  `working` (provate dal diff del piano raster), `fixed`, `planned` separate e mai selezionabili.
- Kit (`integration/evolv-app/`): estensione `editor-port.ts` (`editorExtension(engine)` → `editor`, `applyOption`,
  `colours`; la porta v1 non cambia), adapter v04 che registra i livelli colore derivati del manifest (`derived`) come
  parti (colore occhi 8/8 per base, disegnato da `resolveLayers`), `rn/AvatarEditorV4.tsx` (tile ≥ 44 pt, gruppo
  "Coming with new art" chiuso, solo con `showPlanned`), `AvatarLayers` con `breathLift` (respiro = sollevamento
  rigido, niente scala). **[Verificato]** su una copia temporanea di evolv-app f20edca con import `1f3001b`:
  avatar-engine 151 passati / 7 saltati / 0 falliti, mobile tsc ok + 61/61. **[Non verificato]** su device:
  `AvatarEditorV4` e `breathLift` non sono mai stati renderizzati.
- Opzioni funzionanti oggi: uomo 15 (occhi 8, capelli 2, barba 2, top 3), donna 8 (occhi 8). Vista `full`
  disabilitata (manca il master a figura intera). Nessun blink (nessun overlay occhi chiusi pubblicato).
- Studio web della landing: stesso modello, stesse regole (`src/components/avatar/Customizer.tsx`, test
  `tests/avatar-editor-v4.mjs`: ogni opzione working cambia l'immagine dello stage, ogni planned è disabilitata).
