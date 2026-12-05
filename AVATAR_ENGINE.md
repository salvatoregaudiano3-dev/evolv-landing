# EVOLV — Avatar Engine 2.5D (v0.3)

_Branch `claude/evolv-avatar-25d-v03` · prototipo tecnico funzionante · solo vista frontale_

## 1. Cosa è (e cosa non è)
- **È** un motore di composizione **vettoriale parametrico**. Ogni avatar nasce da una configurazione JSON: parti modulari (testa, occhi, capelli, capi…) generate su un rig comune e disegnate in livelli ordinati. Nessuna immagine viene pre-renderizzata per ogni combinazione.
- **Non è** 3D e **non ruota a 360°**. Mancano viste laterali e posteriori, che richiedono asset dedicati (vedi `AVATAR_ASSET_MANIFEST.md`).
- Lo stile è "illustrazione digitale semi-realistica" ottenuta con gradienti, luci e ombre neutre. La qualità attuale è di livello prototipo: per arrivare al livello di un'illustrazione professionale serve un illustratore che produca le parti con la pipeline descritta nel manifest.

## 2. Perché questa architettura (ricerca, dicembre 2026)
| Opzione | Licenza / costo | Esito |
|---|---|---|
| Live2D Cubism SDK | Licenza di pubblicazione; piano a pagamento per aziende con ricavi ≥ ¥10M ([license](https://www.live2d.com/en/sdk/license/)) | Scartata: servizio a pagamento |
| Rive | Runtime MIT gratuito, ma l'export per le app richiede un posto editor a pagamento ([pricing](https://rive.app/pricing)) | Rimandata: valutabile in futuro per le animazioni complesse |
| Spine | Runtime con licenza proprietaria; serve una licenza Spine ([LICENSE](https://raw.github.com/EsotericSoftware/spine-runtimes/master/LICENSE)) | Scartata |
| DragonBones runtime | MIT | Possibile, ma l'editor è fermo e non ci sono asset semi-realistici |
| PixiJS 8 | MIT | Ottimo renderer, ma non serve per livelli vettoriali; utile in futuro per atlas raster |
| react-native-skia | MIT; supporta `Path`, gradienti e `Vertices` (mesh) ([docs](https://shopify.github.io/react-native-skia/docs/shapes/vertices)) | **Target del renderer nativo** |
| Asset 2D modulari open (Kenney CC0, Zen Character Creator GPL, pacchetti itch CC0) | Liberi, ma stile flat/cartoon | Scartati per lo stile: nessun asset semi-realistico CC0 trovato |

Conclusione: il motore in TypeScript puro (nessuna dipendenza, nessun costo) produce un **modello di disegno indipendente dal renderer**, fatto di stringhe di path SVG, gradienti e clip. Le stesse stringhe valgono per l'SVG nel web e per `Skia.Path.MakeFromSVGString` in React Native.

## 3. Struttura
```
src/avatar-engine/
  catalog.ts     opzioni (id, etichetta, parametri numerici, generi) e palette
  config.ts      AvatarConfig, DEFAULTS, sanitize, toJSON/fromJSON (schema "evolv.avatar" v1), switchGender, randomize
  geometry.ts    Catmull-Rom → Bézier, simmetria, limb() (arti rastremati), PRNG deterministico, colori
  parts/         generatori: head, body, hair, garments, extras (barba, accessori), util
  compose.ts     compose(config, {lod}) → Model; LAYER_ORDER; clipRuns(); scale testa/corpo
  animation.ts   canali (respiro, blink, testa), registro CLIPS, rigTransforms()
  svg.ts         serializzazione statica (export, test, snapshot server)
  index.ts       API pubblica + frame(view, gender)
src/components/avatar/
  AvatarSvg.tsx  renderer React SVG (memo per valore, animazione via setAttribute)
  Customizer.tsx configuratore
```

## 4. Sistema di coordinate e rig
- Unità motore: tela **1000 × 2000**, asse centrale `x = 500`, **suolo `y = 1938`**, luce chiave in alto a sinistra.
- Ancore (`Model.anchors`): `neck [500,452]` (pivot della testa), `waist [500,940]` (pivot del respiro), `lidL`/`lidR` (pivot delle palpebre), `ground`, `face`.
- La testa è disegnata in un proprio spazio (riferimento maschile: sommità 168, occhi 318, bocca 405, mento 460). Viene poi scalata attorno al collo: `headScale` 0,84 per l'uomo e 0,80 per la donna, `headDrop` 16, per un totale di circa 7,3 teste di altezza.
- Il corpo femminile è scalato di 0,94 attorno al suolo. Le corporature femminili derivano da quelle maschili con fattori (spalle ×0,8, fianchi ×1,12…).
- **Rig** (gruppi di trasformazioni): `root` → `upper` (respiro) → `head` (rotazione e deriva) → `lidL`/`lidR` (blink).
- **Ordine dei livelli** (globale, indipendente dal rig):
  `shadow, hairBack, arms, torso, legs, shoes, bottom, top, bodyAcc, ears, head, eyes, lidL, lidR, brows, nose, lips, beard, hairFront, headAcc`.
  Ogni livello porta il transform del proprio rig, quindi l'ordine di profondità resta corretto anche quando i livelli appartengono a rig diversi.

## 5. Deformazione controllata
- Ogni categoria morfologica è un **vettore di parametri**, non un disegno separato. Esempi:
  - volto: `temple, cheek, jaw, jawY, chin, chinY`;
  - occhi: `w, h, tilt, lid`;
  - naso: `w, len, tip, bridge`;
  - labbra: `w, up, low`;
  - corporature: `shoulder, chest, waist, hip, arm, forearm, thigh, calf, neck, mass`.
- I capi leggono gli stessi giunti del corpo (`rig()`, `shoulderLine()`), quindi una maglia si adatta a qualsiasi corporatura senza asset aggiuntivi.
- Per aggiungere un'opzione basta una riga nel catalogo con nuovi parametri. Il test "nessuna opzione è un no-op" verifica che ogni opzione cambi davvero il disegno.

## 6. Colore
- Pelle, capelli, occhi e capi sono **tinte**: il colore base è la tinta, mentre ombre e luci sono sovrapposizioni neutre (nero/bianco con alpha, bordo freddo).
- Ne segue che qualsiasi colore esadecimale funziona, compreso il selettore libero, senza produrre varianti di asset.
- Barba e sopracciglia derivano dal colore dei capelli.

## 7. Animazione
- I canali sono funzioni pure del tempo che scrivono in una `Pose`:
  - `breathing`: periodo 4,3 s, torace −2,2 unità e scala 1,006;
  - `blinking`: circa 160 ms, intervalli irregolari, doppio blink occasionale, deterministico;
  - `headIdle`: rotazione ±1,6°.
- `AvatarSvg` aggiorna solo l'attributo `transform` dei gruppi tramite `requestAnimationFrame`, senza re-render React:
  - aggiornamento a 30 Hz, perché il movimento è lento e così il lavoro di disegno si dimezza;
  - si ferma fuori viewport (`IntersectionObserver`) e con la tab nascosta;
  - è disattivato con `prefers-reduced-motion`;
  - si mette in pausa mentre la camera si muove.
- `CLIPS` dichiara cosa è pronto (idle, breathing, blink, head, espressioni parametriche) e cosa è **pianificato**, con gli asset necessari: walk, run, workout, reading, study, meditation, rest. L'app può interrogarlo invece di simulare animazioni che non esistono.

## 8. Rendering e prestazioni
- **Clip raggruppati** (`clipRuns`): le forme consecutive con lo stesso clip finiscono in un unico `<g clip-path>`. Era il costo dominante: misurato in Chromium, da 44 a 60 FPS di idle sullo stage.
- **LOD**: `compose(c, { lod: "low" })` riduce di circa il 75% le ciocche e le trame procedurali. Le miniature passano da circa 940 a circa 380 path.
- **Camera**: il viewBox finale si applica subito (un solo repaint nitido), poi una trasformazione CSS composita anima dall'inquadratura precedente. Durante lo zoom l'immagine può risultare un po' morbida per pochi decimi di secondo.
- **React**:
  - `AvatarSvg` fa memo per valore (JSON della configurazione);
  - pannello delle opzioni e miniature si aggiornano in modo differito (`useDeferredValue`), quindi stage e camera hanno la priorità.
- **Deterministico**: stesso input, stesso output (PRNG con seme). Rendering server e client coincidono, senza mismatch di idratazione.

### Misure (Chromium headless, emulazione iPhone 15, `tests/avatar-perf.mjs`)
| Metrica | CPU 1× | CPU 4× (CDP) |
|---|---|---|
| Idle (cadenza rAF) | 60 FPS, p95 16,7 ms | 55,7 FPS, p95 33,3 ms |
| Solo movimento camera | 60 FPS | 50,2 FPS |
| Cambio tab + camera | 53,1 FPS (frame peggiore 117 ms) | 43,5 FPS |
| Latenza cambio opzione → frame dipinto | 24–29 ms | 69–110 ms |
| Nodi DOM dello studio / path dello stage | 4.195 / 942 | — |
| JS trasferito dalla pagina (`next start`, compresso) | 224 KB | — |
| Chunk con motore + configuratore | 258 KB raw, circa 90 KB gzip | — |

**Limiti delle misure**:
- sono macchine container con rasterizzazione software;
- la cadenza rAF in headless non include tutto il lavoro di compositing e GPU;
- **non sono misure su iPhone o Safari reali** e non dimostrano i 60 FPS su dispositivo.

Prima dei numeri attuali, la versione senza raggruppamento dei clip misurava 46 FPS di idle e 15 FPS di camera a CPU 1×.

## 8b. Livelli raster (illustrazioni AI)
- `src/avatar-engine/raster.ts`: tela 1024 × 1536, ancore **misurate** sulle master, `depicts` (cosa mostra la master), registro `RASTER_PARTS` letto dal manifest generato `raster-manifest.ts` (parti per opzione, stato QA, miniature), `composeRaster(config)` che restituisce i livelli ordinati con `LAYER_ORDER` e **l'elenco delle scelte non ancora illustrate** (mai sostituite in silenzio), `rasterFrame(view, g)` per le inquadrature volto/busto e `masterLook()`.
- `src/components/avatar/RasterAvatar.tsx`: renderer SVG con `<image>`; anima il respiro (e il blink quando esiste un overlay a occhi chiusi, vedi sotto), come animazione composita (Web Animations API, `scaleY` sul box) invece di un attributo SVG riscritto 30 volte al secondo. Le master sono immagini uniche: il movimento della testa richiede un livello separato.
- Studio **pubblico** (predefinito): solo Illustrated, solo le opzioni che funzionano davvero (look della master + parti con QA ok, `publicOptions()`), una categoria compare solo se offre almeno 2 opzioni. Niente "Full", niente pannello "Engine status". Randomize e Reset restano dentro le opzioni illustrate (`randomPublic()`, `masterLook()`). Le scelte salvate che non sono pubbliche mostrano la master (`publicLook()`), senza perdere la configurazione.
- Studio **dev** (`?studio=dev`, ricordato in `localStorage["evolv.avatar.studio"]`; `?studio=public` lo spegne): selettore Illustrated / Vector, tutte le opzioni, badge "Art" e badge "QA" per le parti da correggere.
- Miniature: nello studio pubblico sono WebP statici 288 × 288 generati dagli asset (`build_parts.py`), con `loading="lazy"`, `decoding="async"` e un segnaposto del colore medio che sfuma all'arrivo dell'immagine. Nessun SVG nel pannello: lo studio pubblico conta circa 50 nodi DOM (prima 2.900–13.600). Nello studio dev le miniature vettoriali diventano un `<img>` con un SVG serializzato una sola volta quando il riquadro si avvicina allo schermo, in coda (al massimo ~6 ms per fotogramma) e in cache (300 voci).
- Risoluzioni: `full` 1024 × 1536 (6,3 MB decodificati per una tela intera) e `md` 768 × 1152 (3,5 MB) in `…/md/`. `chooseTier()` sceglie la più piccola che copre lo stage con almeno 1 pixel immagine per pixel del dispositivo: un iPhone a DPR 3 usa `full` anche sul busto, un desktop 1× usa `md`. Lo stage non disegna né scarica nulla finché non si è misurato, così la prima immagine è già quella giusta. Le miniature usano un terzo livello (288 px).
- Parti: `scripts/avatar/extract_layer.py` (dev, Pillow + numpy) allinea una variante ChatGPT alla master e ne estrae la parte. Parti registrate: `m/hair_slick.webp` (`hairFront`) `m/beard_short.webp` (`beard`: correzione del tono per lato e adattamento della mascella sotto la bocca) `m/top_hoodie.webp` (`top`: allineamento sul collo, solo tessuto, pelle e testa della master protette) `m/top_tank.webp` (`top-reveal`: corpo della variante con la pelle scoperta, tono corretto e **base sostitutiva** `bust_base_tank.webp` tramite `RasterPart.base`) e `f/top_tank.webp` (stesso tipo, top sportivo femminile con base `f/bust_base_tank.webp`).
- Pipeline completa (sorgenti, manifest, build batch, anche per la donna): `AVATAR_AI_ASSET_LIST.md` §13; import in blocco §17, report QA §18.
- **Viste e master (manifest v3, dicembre 2026)**: le master (look `depicts` e una master per vista con tela e ancore) vengono da `scripts/avatar/masters.json` attraverso il manifest; `RASTER_MASTERS[g]` mantiene i campi del busto (`src`, `canvas`, `anchors`) e aggiunge `views` (`bust`, e `full` quando arriva una master a figura intera, specifiche in `AVATAR_AI_ASSET_LIST.md` §19). Ogni parte ha `view`. `rasterHasView(g, "full")`; `rasterFrame("full", g)` e `composeRaster(c, ref, "full")` funzionano solo con una master `full` (altrimenti errore esplicito). Lo studio oggi disabilita "Full" in Illustrated: per abilitarlo quando arriva la master, in `Customizer.tsx` `stageView` deve restare `"full"` se `rasterHasView(g, "full")`, passare la vista a `rasterFrame`/`composeRaster`/`rasterPlan` e disabilitare "Full" solo se la vista manca.
- **Occhi chiusi**: overlay `eyesClosed` nel manifest (`blinks`), restituito da `composeRaster()` come `blink` solo se esiste per il look e ha QA ok; `RasterAvatar` (prop `blink`) lo mostra nelle finestre di `rasterBlinkWindows()` (stessa temporizzazione di `blinkAt()`), sotto i capelli anteriori (`rasterLayerZ`). Oggi nessun overlay: nulla cambia a schermo. Lo studio deve passare `blink={stageRaster.blink && { ...stageRaster.blink, src: rasterTier(stageRaster.blink.src, tier) }}` a `RasterAvatar` (modifica a `Customizer.tsx`, non ancora fatta). Specifiche: `AVATAR_AI_ASSET_LIST.md` §20.
- Caricamento (dicembre 2026, sostituisce il precaricamento di tutte le parti): `rasterPlan()` nel motore e `src/components/avatar/rasterCache.ts` nel browser.
  - All'apertura si scaricano solo i livelli a schermo (1 immagine, 75 KB, contro 6 immagini e 387 KB prima).
  - Aprendo una categoria si scaricano in idle solo le sue opzioni illustrate, senza decodificarle (circa 100 KB ciascuna).
  - La decodifica parte all'intenzione sul riquadro (pointerenter, pointerdown, focus) e lo stage cambia livelli solo a decodifica finita (`HTMLImageElement.decode()`, fuori dal thread principale): niente livello vuoto, niente decodifica dentro un fotogramma.
  - Cache limitata a 6 immagini decodificate (al massimo circa 38 MB se fossero tutte tele intere da 6,3 MB = 1024 × 1536 × 4; con le parti ritagliate molto meno, vedi "Ritaglio dei livelli"), la meno usata esce per prima. Il limite riguarda solo i riferimenti tenuti dal codice: il browser libera la bitmap quando nessuno la disegna più, ma la sua cache interna non è controllabile.
- Fotogrammi lenti (trace Chromium, CPU 4×): i picchi da 150–500 ms non venivano dalla decodifica delle immagini (thread secondari, massimo 90 ms) ma dal thread principale: ricalcolo stili, paint e composizione quando un cambio di scheda o di genere ricostruisce le miniature vettoriali (fino a ~13.000 nodi nella scheda Face). Correzione: `content-visibility: auto` sui riquadri, così quelli fuori dal carosello orizzontale saltano stile, layout e paint.
- Asset: `public/avatar/raster/{m,f}/bust_base.webp` (alpha normalizzato, RGB azzerato sotto i pixel trasparenti), parti e basi ridotte ritagliate, `…/md/*.webp`, `…/thumb/{slot}-{valore}.webp`. Sorgenti a tela intera delle parti: `art/avatar/layers/{m,f}/*.webp`.
- QA geometrico delle parti: `AVATAR_AI_ASSET_LIST.md` §15.

### Ritaglio dei livelli (dicembre 2026)
- Ogni parte (capelli, barba, top) e ogni base ridotta (`bust_base_tank`) è pubblicata **ritagliata** al riquadro dei suoi pixel con alpha > 0, più un margine trasparente di 12 px, allineato a multipli di 4 px della tela. Il manifest porta per ogni parte `box: [x, y, w, h]` (px della tela) e `baseBox` per la base ridotta; `composeRaster()` restituisce quei valori come `x/y/w/h` del livello e `RasterAvatar` disegna `<image>` lì. Le coordinate restano sempre in px della tela: il file `md/` è lo stesso riquadro × 0,75 (multipli di 4 → pixel interi, ritaglio esatto), quindi `rasterTier()` cambia solo l'URL.
- Le master `bust_base.webp` restano a tela intera: il contenuto occupa tutta la tela (maschio da y = 21, femmina da y = 0), ritagliarle non risparmierebbe nulla.
- Sorgenti: l'estrazione scrive i livelli **non ritagliati** in `art/avatar/layers/{m,f}/` (versionati, sono i file a tela intera pubblicati prima). QA e miniature leggono quelli; `build_parts.py --post` rifà ritagli, `md/`, miniature, QA e manifest solo da lì ed è idempotente (due esecuzioni → file identici byte per byte, verificato con sha256 su `public/avatar/raster`, `art/avatar/layers`, report e manifest).
- Codec: WebP **lossless** dei pixel decodificati. Il ritaglio rimesso al suo riquadro è identico pixel per pixel al file a tela intera di prima (controllato a ogni build: `crop of … is not pixel-identical` blocca la pipeline). Il `md/` è la stessa resa di prima (Lanczos premoltiplicato + WebP q84, decodificato) ritagliata. `--crop-codec lossy` riencoda i ritagli (q88/q84): file più piccoli, ma una seconda generazione lossy (scarto massimo misurato 30/255 premoltiplicato sul `md`, 17/255 sul `full`; media < 0,7/255).
- `rasterDecodedBytes(src | layer)` restituisce i byte decodificati reali di un file al suo livello di risoluzione (URL `…/md/…` = × 0,75 per lato), `rasterBox(src)` il suo riquadro; `RASTER_DECODED_BYTES` resta il caso peggiore (tela intera).
- Misure (file e memoria decodificata RGBA, prima → dopo, lossless):

| asset | file full | file md | decodificato full | decodificato md |
|---|---|---|---|---|
| m/hair_slick (432 × 336) | 36,1 → 90,7 KB | 22,0 → 55,1 KB | 6,29 → 0,58 MB (−91 %) | 3,54 → 0,33 MB |
| m/beard_short (372 × 300) | 52,2 → 124,3 KB | 36,2 → 80,9 KB | 6,29 → 0,45 MB (−93 %) | 3,54 → 0,25 MB |
| m/top_hoodie (1024 × 836) | 65,6 → 274,8 KB | 36,3 → 126,8 KB | 6,29 → 3,42 MB (−46 %) | 3,54 → 1,93 MB |
| m/top_tank (1024 × 804) | 94,6 → 419,7 KB | 50,7 → 196,8 KB | 6,29 → 3,29 MB (−48 %) | 3,54 → 1,85 MB |
| m/bust_base_tank (452 × 724) | 62,5 → 252,6 KB | 36,7 → 148,5 KB | 6,29 → 1,31 MB (−79 %) | 3,54 → 0,74 MB |
| f/top_tank (1024 × 712) | 98,7 → 342,7 KB | 57,8 → 180,7 KB | 6,29 → 2,92 MB (−54 %) | 3,54 → 1,64 MB |
| f/bust_base_tank (492 × 820) | 71,0 → 274,5 KB | 43,0 → 162,3 KB | 6,29 → 1,61 MB (−74 %) | 3,54 → 0,91 MB |
| m, f bust_base (tela intera) | invariato | invariato | 6,29 MB | 3,54 MB |

| look | decodificato full | decodificato md | trasferimento full | trasferimento md |
|---|---|---|---|---|
| m master (crop + stubble + tee) | 6,3 → 6,3 MB | 3,5 → 3,5 MB | 76 → 76 KB | 45 → 45 KB |
| m slick + short + hoodie | 25,2 → 10,7 MB | 14,2 → 6,0 MB | 230 → 566 KB | 140 → 308 KB |
| m slick + short + tank | 25,2 → 5,6 MB | 14,2 → 3,2 MB | 245 → 887 KB | 146 → 481 KB |
| f tank | 12,6 → 4,5 MB | 7,1 → 2,5 MB | 170 → 617 KB | 101 → 343 KB |

- Costo: il lossless pesa da 2,2 a 4,4 volte di più in rete per le parti (l'apertura non cambia: mostra solo la master). Con `--crop-codec lossy` i ritagli pesano fra il 12 % in meno e l'1 % in più di prima (es. slick + short + hoodie 230 → 214 KB full, 140 → 136 KB md) con la stessa memoria decodificata, al prezzo dello scarto lossy indicato sopra.
- Identità verificata: (a) Python, base + livelli ritagliati messi al loro riquadro contro il composito a tela intera di 4915e42, 14 combinazioni (12 maschili, 2 femminili) × 2 livelli di risoluzione: identici bit per bit (scarto 0). (b) Chromium headless, screenshot dello stage contro la build 4915e42: desktop 1× (`md`) 13 combinazioni identiche; iPhone 15 (`full`, DPR 3) 14 combinazioni, identiche senza top, con hoodie/tank una sola riga di dispositivo differisce (≤ 186 px, scarto massimo 6–7/255, media ≤ 0,00007): stessa riga per uomo e donna, quindi un effetto di rasterizzazione (probabilmente il bordo di una tile GPU che campiona un'immagine di dimensioni diverse), non dei pixel sorgente. La build di riferimento ripetuta due volte dà scarto 0.

### Scalabilità (obiettivo: 500 asset senza caricarli insieme)
- Nessun elenco scritto a mano: `parts.json` → `build_parts.py` → `raster-manifest.ts`. Aggiungere un asset non tocca il TypeScript.
- Rete e memoria crescono con ciò che si guarda, non con il catalogo: all'apertura solo i livelli a schermo; aprendo una categoria solo le sue miniature visibili (lazy) e un prefetch in idle dei suoi livelli; decodifica solo sull'intenzione; 6 immagini decodificate al massimo tenute dal codice.
- Il manifest è nel bundle JS. Oggi (v3, con le master e le loro ancore) 5 parti e 10 miniature = 2,6 KB (0,8 KB gzip).
- **Ricerche indicizzate (dicembre 2026)**: `createRasterEngine(manifest)` costruisce una volta gli indici per genere/vista/slot/valore e per URL; `composeRaster`, `rasterHas`, `publicOptions`, `isPublicOption`, `rasterOptionSources`, `rasterPlan`, `rasterBox` non scorrono più l'elenco delle parti. Le funzioni esportate sono quelle dell'istanza costruita sul manifest generato: API sincrona invariata.
- **Misure su 500 parti sintetiche** (`tests/avatar-pipeline.test.ts`, in memoria; Node 22, container condiviso, valori indicativi): `composeRaster` 5–7 µs, `publicOptions` 7–10 µs, `rasterPlan` 15–17 µs per chiamata; con il vecchio `raster.ts` lineare sulle stesse 500 parti (misura una tantum) 17–25 µs, 8–9 µs e 32–35 µs. Manifest: 134 KB JSON minificato, **9,0 KB gzip** (la stima precedente di 15–20 KB era pessimista); per genere 82 KB (m) e 51 KB (f).
- **Divisione per genere** (implementata, spenta sotto la soglia): oltre `SPLIT_PARTS` = 300 parti (o con `build_parts.py --split-manifest`) i dati di parti, overlay e miniature vanno in `public/avatar/raster/{g}/manifest.json`; il manifest TS tiene tiers, master e `split: {g: url}`. Il client chiama `await loadRasterGender(g, fetchJson)` prima del primo render di quel genere (`rasterGenderLoaded(g)` dice se serve); prima del caricamento lo studio vede solo il look della master. Perché 300: a 500 parti il costo è ancora piccolo (9 KB gzip, microsecondi per ricerca); a 300 (~80 KB minificati) il JSON da analizzare all'avvio comincia a pesare più della richiesta in più, e la divisione dimezza ciò che una pagina carica (un solo genere). [Ipotesi] la soglia va rivista misurando il tempo di parse sul telefono più lento supportato. Lo studio (`Customizer.tsx`) oggi non chiama `loadRasterGender`: va aggiunto prima di superare la soglia.
- Le righe di miniature sono caroselli orizzontali con `content-visibility: auto`: con 30–50 opzioni per categoria il DOM resta di poche centinaia di nodi. Oltre, servirebbe una lista virtualizzata.
- Ritaglio dei livelli fatto (vedi sopra): capelli −91 %, barba −93 %, top −46/−54 %, basi ridotte −74/−79 % di memoria decodificata. Limite residuo: le master restano 6,3 MB (full) e i top a tutta larghezza restano oltre 3 MB; ritagliare di più richiederebbe di dividere un top in più pezzi.
- Misure (stesso script, modalità Illustrated predefinita): idle 59,7 FPS (CPU 1×) e 59,3 FPS (CPU 4×); camera 60 / 56,1 FPS; cambio tab + camera 55 / 43,5 FPS. Sono misure in Chromium headless, non su iPhone.

## 9. Configurazione, salvataggio, import/export
- JSON di esempio: `{"schema":"evolv.avatar","version":1,"avatar":{...}}`.
- `sanitize()` ripara id sconosciuti, colori non validi e opzioni non compatibili con il genere (es. barba sulla base femminile) e restituisce gli avvisi. Il configuratore li mostra all'import.
- Salvataggio automatico in `localStorage["evolv.avatar.v1"]` (debounce 250 ms), ripristinato dopo l'idratazione.

## 10. Portabilità in React Native (piano)
Guida completa: **`AVATAR_MOBILE_PORT.md`** (cosa copiare in `evolv-app`, sincronizzazione, mappatura Skia, budget di memoria, piano di test su device).
1. Il motore è TypeScript puro, senza DOM: lo provano `npm run typecheck:engine` (`tsconfig.engine.json`, solo `lib: ES2022`, nessun tipo DOM o Node) e `tests/avatar-portability.test.ts` (ogni modulo importato ed eseguito con le globali del browser intercettate).
2. Contratti indipendenti dal renderer in `contracts.ts`, prodotti da funzioni pure in `render-plan.ts`: `vectorPlan()` (paint normalizzati e deduplicati, run di clip, path), `rigMatrices()` (matrici numeriche equivalenti a `rigTransforms()`), `rasterRenderPlan()` (livelli con box, tier, asset risolto, byte decodificati), `AssetResolver`, `AnimationClock`/`clipSampler()`, `createDecodeCache()` (LRU per byte con livelli fissati), `avatarCodec`, `manifestFingerprint()`.
3. Renderer Skia da scrivere nell'app: `Skia.Path.MakeFromSVGString` per i path, `LinearGradient`/`RadialGradient` dai paint, `Group clip` per run dentro il `Group` del rig, matrici del rig guidate da Reanimated, `Image` + `useImage` per i livelli raster (immagini separate, non atlas). Nessuna parte Skia è stata eseguita in questo repository.

## 11. Limiti noti
- Solo vista frontale; nessuna camminata, corsa, allenamento o pose sedute.
- Ricci e capelli lunghi sono le parti meno convincenti; mani semplificate.
- Il riferimento visivo citato nel brief **non era allegato**: la direzione artistica è un'interpretazione del testo.
- Non c'è ancora un renderer React Native (solo il piano).
