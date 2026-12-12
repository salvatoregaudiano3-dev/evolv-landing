# evolv-app integration kit (avatar engine, raster manifest v3, editor V4)

For the evolv-app session. Everything here was written in the landing repository and **proved on a
scratch copy of `evolv-app` at `integration/redesign-v2` (f20edca, which already contains the v04 kit imported at
c28e168)**: nothing was committed or pushed to evolv-app. No React Native code was rendered: there is no device or
simulator here.

Legend: **verified** = run here (Node 22, tsc, vitest); **implemented-untested** = compiles against the real types,
never executed on a device.

## V6 (2026-12-12): linea del petto, cornice `chestY`, contorno della testa, corporature ristrette

Cosa cambia nelle immagini dei corpi V6 (16 busti larghi 1536×1536 `{m,f}_wbust_<build>.png`, 16 figure intere
1024×2048 `{m,f}_full_<build>.png`, rifinite il 2026-12-12; QA della rifinitura: 18 pass / 11 review / 3 fail, fail =
`m_full_very-slim`, `m_full_very-full`, `m_wbust_slim`). Tela e posizione della testa non cambiano.

1. **Linea del petto:** ogni busto largo finisce a una riga fissa: alpha 0 sotto la riga 1300 (rampa di 3 px).
   Misurato: 16/16 busti, ultima riga opaca 1299, alpha massimo sotto 1300 = 0.
2. **Contorno della testa:** sopra il mento il contorno della figura è l'alpha della testa master (tolto l'alone chiaro
   generato attorno ai capelli). Misurato contro l'alpha di `bust_base.webp` spostato di +256: differenze ≤ 32 livelli
   (compressione WebP della master) dalla cima fino alla riga 571 (uomo) / 737 (donna); differenze maggiori solo nelle
   ultime 128 / 50 righe sopra l'ancora del mento (mascella/collo, dove si unisce il corpo): uomo 891–1841 px,
   donna 206–461 px per corporatura.
3. **Corporature ristrette:** `m_full_very-slim` e `f_full_slim` ristrette in orizzontale riga per riga sotto il taglio
   del collo della master (testa intatta). Larghezza opaca per fascia (righe 500–700 / 800–1000 / 1100–1300, braccia
   comprese): uomo very-slim 467 / 648 / 585 px contro slim 510 / 667 / 663; donna slim 403 / 478 / 496 contro very-slim
   399 / 525 / 547. **Da guardare:** nella figura intera della donna `slim` ora è più stretta di `very-slim` in vita e
   sui fianchi (la misura include le braccia, quindi non è la larghezza del corpo: serve un controllo a occhio).

### Motore: cornice del busto sulla linea del petto (commit `5e83b76`)

- Nuovo campo facoltativo `chestY` della vista busto (manifest `masters[g].views.bust.chestY`, master
  `views.bust.chestY`, px di tela); costante `BUST_CHEST_Y = 1300` in `bust-canvas.ts` (Python:
  `bust_canvas.CHEST_Y`); `build_parts.py` lo copia da `masters.json` se presente; `widenRasterManifest` lo conserva
  (+ dy dell'origine).
- Con `chestY`: `rasterFrame("bust")` ha la stessa larghezza (`min(W, 1024)`), lo stesso 4:5 e lo stesso x0 di prima, ma
  il bordo inferiore è sulla linea del petto (y0 = chestY − h). Se così il punto più alto del viso (`top`) finisse fuori
  dalla cornice, resta la cornice di prima (top − 55). Cornice, inquadratura `face` e ritaglio invariati per il resto.
- Senza `chestY`: **cornici e piani identici byte per byte** (test con le impronte di 6 manifest calcolate prima
  della modifica: pubblicato, allargato, allargato senza ritaglio, V5 legacy, V5 largo, corporature).
- Test del motore nella landing (`npm test`): **142/142** (139 prima, + 3 nuovi); `tsc` e `typecheck:engine` ok; test
  Python `test_bust_canvas` e `test_pipeline` ok.
- **Effetto a schermo (da decidere guardandolo):** con `chestY` = 1300 la cornice del busto passa da y 148 (uomo) /
  103 (donna) a y 20 per entrambi: stessa dimensione della testa, ma **la testa scende di 128 px (uomo) / 83 px
  (donna) nella cornice**, cioè il 10 % / 6,5 % dell'altezza; si vede più spalla e petto, il taglio dell'arte coincide
  col bordo. Il manifest pubblicato oggi non ha `chestY`: nell'app non cambia nulla finché la pipeline non pubblica i
  busti V6 con `chestY`.

### Controlli del kit sulle immagini V6 (manifest di PROVA, mai pubblicato)

Script: `scripts/avatar/v6_kit_measure.py` → `v6_kit_check.ts [per-body]` → `v5_kit_composite.py` (invariato) →
`v6_kit_frame.py`. Stesso manifest di prova del V5 (§3), più `chestY = BUST_CHEST_Y` sulla vista busto. Copia delle
immagini fatta a rifinitura conclusa (32 righe `qa5` nel log); 128 piani, V5 attivo 128/128.

| Controllo | Risultato V6 | Stato |
|---|---|---|
| Testa sul busto largo | 16/16 errore 0 px; composito: spostamento migliore (0,0), differenza media 2,5–2,8 | verified |
| Testa sulla figura intera, una affine per genere | uomo ≤ 1 px (very-full 1); donna 0–6 px (very-slim 2, slim 1, medium 0, athletic 5, muscular 6, curvy 2, full 3, very-full 6) | verified |
| Testa sulla figura intera, un'affine per corpo | 16/16 errore 0 px; composito: spostamento migliore (0,0), differenza media 3,9–4,9 | verified |
| Capelli e barba (uomo, slick + barba corta) | sulla testa in tutte le 8 corporature, busto e figura intera (controllo visivo dei compositi, stessa affine della testa) | verified (a occhio) |
| Look della master in modalità V5 | uomo `hair:crop`, `beard:stubble`; donna `hair:ponytail` ancora `missing` (come V5) | verified (limite aperto) |
| Vestiti | felpa e canotta `missing` su ogni corpo V6 (nessuna arte per corporatura) | verified (limite aperto) |
| Persistenza degli 8 id di corporatura | test "every build id … survives customizer set → save → load" passato (dentro i 142/142) | verified |

**Quanto del busto esce dalla cornice `chestY`** (cornice 256, 20, 1024 × 1280; colonne della figura con alpha > 0
fuori da x 256–1280):

| Corporatura | uomo: colonne fuori | px fuori | donna: colonne fuori | px fuori |
|---|---:|---:|---:|---:|
| very-slim | 14,4 % | 4,9 % | 5,9 % | 1,3 % |
| slim | 15,0 % | 6,4 % | 6,1 % | 1,8 % |
| medium | 13,1 % | 5,2 % | 6,7 % | 2,5 % |
| athletic | 17,0 % | 5,6 % | 8,4 % | 3,0 % |
| muscular | 25,6 % | 12,9 % | 10,4 % | 3,9 % |
| stocky / curvy | 19,3 % | 7,7 % | 10,2 % | 3,4 % |
| full | 18,7 % | 7,2 % | 14,5 % | 4,9 % |
| very-full | 17,2 % | 5,6 % | 20,1 % | 7,8 % |

In verticale: 0 righe sotto la cornice (il busto finisce a 1299). Donna: 20 righe sopra la cornice (capelli della
master, già presenti nella master pubblicata fino alla riga 0; la cornice senza `chestY` ne tagliava 103). La
decisione aperta del V5 resta: le spalle delle corporature larghe escono di lato (uomo muscular fino a 177 px per lato).

**Memoria (look decodificato, MB):** busto uomo 7,84–8,86 (tier pieno) / 4,41–4,99 (md); busto donna 6,59–7,58 /
3,70–4,27; figura intera uomo 6,56–7,71 / 3,69–4,34; donna 4,33–5,50 / 2,43–3,10. Tutti sotto i 16 MB di un look
(il busto costa meno che col V5 perché il riquadro del corpo finisce a 1300).

**Cache LRU, due giri delle 8 corporature:**

| Vista, tier | Budget | Picco (MB) | Espulsioni | Decodifiche 1° / 2° giro |
|---|---|---:|---:|---:|
| busto, pieno | 48 MB (`low`) | 46,9 (u) / 43,0 (d) | 9 / 9 | 11 / **8** (u), 9 / **8** (d) |
| busto, md | 48 MB | 29,8 (u) / 27,4 (d) | 0 | 11 / 0, 9 / 0 |
| busto, pieno | 96 MB (`default`) | 52,9 (u) / 48,7 (d) | 0 | 11 / 0, 9 / 0 |
| figura intera, pieno | 48 MB e 96 MB | 44,2 (u) / 32,9 (d) | 0 | 11 / 0, 9 / 0 |

Il consiglio del V5 resta valido: nell'editor delle corporature sui telefoni `low` usare il tier md.

**Tempo del piano a ogni cambio di corporatura** (Node 22, µs: primo piano, mediana, 95° percentile, massimo): busto
uomo 42 / 16 / 25 / 480, figura intera uomo 41 / 9 / 24 / 661, busto donna 15 / 7 / 11 / 549, figura intera donna
10 / 6 / 8 / 269. Hermes non misurato. Prefetch: 4 corporature vicine, 1 file ciascuna (md 3,5–4,0 MB busto uomo,
3,2–3,4 busto donna, 2,7–3,2 / 1,9–2,4 figura intera).

### App: riverifica su una copia di prova di evolv-app f20edca (2026-12-12)

Stessa procedura della RC, su copie di prova (`integration/redesign-v2` @ f20edca, riportate a f20edca pulito prima):
- `import-engine.mjs --ref 5e83b76`: **84 file** (44 cambiati rispetto a f20edca); `--check` dopo l'import: aggiornato.
- `git apply app-patch.diff`: pulito; `gen-avatar-assets.cjs`: **56 asset**, `bundledAssets.ts` identico.
- `npm run typecheck -w @evolv/avatar-engine`: **pass**. `npm test -w @evolv/avatar-engine`: **151 passati, 7 saltati**,
  ma exit 1 per il solito `HookTimeoutError` di `tests/vendor.test.ts` (hook `afterAll`, 10 s); in serie
  (`npx vitest run --dir tests --no-file-parallelism`): una volta di nuovo il timeout, la seconda **4/4 file, 151 / 7,
  exit 0**; `vendor.test.ts` da solo: 9 passati, 1 saltato.
- `npm run typecheck -w @evolv/mobile`: **pass**; `npm test -w @evolv/mobile`: **61/61**.
- `app-patch.diff` rigenerato: **identico byte per byte** (la modifica del motore sta solo in `vendor/`, che la patch
  esclude), quindi non è stato cambiato; `git apply --check` pulito su un secondo checkout fresco dopo l'import.
- **Nuovo ref di import del motore: `5e83b76`.**

### Passi concreti per chi prepara la RC

1. Seguire "Istruzioni per la Release Candidate" §1 con `--ref 5e83b76` (stessa patch, stessi 56 asset).
2. Nessun corpo V6 entra nell'app per ora: il manifest pubblicato non ha corpi/teste V5 né `chestY`, quindi il look è
   quello di oggi. Le immagini V6 sono ancora di validazione (3 fail, 11 review): mai copiarle a mano in `assets/`.
3. Quando la pipeline pubblicherà i corpi V6: in `masters.json` la vista busto deve avere `"chestY": 1300`
   (`bust_canvas.CHEST_Y`) e ogni corpo della figura intera **la sua affine `head` misurata** (non una per genere:
   con una sola la testa della donna sbaglia fino a 6 px).
4. Guardare su dispositivo la nuova cornice del busto (testa più in basso di 128 / 83 px di tela) e decidere se
   tenerla; se no, basta non pubblicare `chestY` (cornice di oggi, il taglio a 1300 resta visibile in basso).
5. Decidere il taglio laterale delle spalle (fino al 25,6 % delle colonne della figura fuori cornice, uomo muscular).

### Problemi aperti (riportati)

- Uomo `crop` + `stubble` e donna `ponytail` in modalità V5: servono parti per acconciatura/barba nel gruppo testa,
  oppure un campo `depicts` della testa nel contratto (decisione aperta).
- Felpa e canotta (e pantaloni, scarpe, orologio nella figura intera) non hanno arte per corporatura: con un corpo V5/V6
  restano `missing`; si vede solo la maglietta del corpo.
- **Nulla è verificato su un dispositivo** (iPhone/Android, Hermes, Metro, Skia vero, memoria nativa).
- Figura intera della donna: la testa misurata va da y 317 a 329 tra le corporature; con affini per corpo il riquadro
  della testa può saltare fino a 12 px di tela (~4 pt) durante il crossfade del corpo se le affini non vengono misurate
  per corpo, ed è comunque da guardare su dispositivo (alternativa: crossfade dell'intero stage).
- Donna, figura intera: `slim` più stretta di `very-slim` in vita/fianchi dopo il restringimento (vedi sopra).

## Istruzioni per la Release Candidate (2026-12-08, ref aggiornato al V6 il 2026-12-12)

Per chi prepara la RC in evolv-app. Tutto è stato rifatto su una copia di prova di evolv-app (`integration/redesign-v2`
@ f20edca); nell'app non è stato committato nulla.

### 1. Passi (in quest'ordine)

```
git switch -c <ramo RC> origin/integration/redesign-v2          # verificato a f20edca
node packages/avatar-engine/scripts/import-engine.mjs --from <checkout di evolv-landing> --ref 5e83b76
git apply <evolv-landing>/integration/evolv-app/app-patch.diff  # 10 file, vendor/ escluso
node apps/mobile/scripts/gen-avatar-assets.cjs                  # 56 asset (il risultato è già nella patch)
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

- **Commit del motore: `5e83b76`** (V6: linea del petto `chestY`, vedi "V6" sotto; prima `358b4a5`). I commit
  successivi del ramo `claude/evolv-avatar-engine-bust1536` toccano solo `integration/**` e `scripts/avatar/v6_kit_*`,
  cioè niente di ciò che l'import copia
  (`src/avatar-engine/**`, `public/avatar/raster/**`, `tests/avatar-engine.test.ts`). Non cambiare `--ref` senza
  rifare questa procedura.
- **Dove vanno i file:** l'import scrive `packages/avatar-engine/vendor/` (non si modifica a mano). La patch aggiunge o
  aggiorna `packages/avatar-engine/src/{adapter-v04,editor-port,avatar-memory,index,public.d}.ts`, i due test del
  pacchetto, `apps/mobile/src/components/avatar/{AvatarLayers,AvatarEditorV4}.tsx` e
  `apps/mobile/src/avatar/bundledAssets.ts`. Le immagini restano in `vendor/public/avatar/raster/`, raccolte da
  `gen-avatar-assets.cjs`. `AvatarLayersSkia.tsx` **non** fa parte della patch: va copiato da `.src/rn/` solo se si
  adotta Skia.
- **Corpi V5 nell'app: non ancora.** Il manifest pubblicato (busto 1024×1536, nessun corpo né testa V5) dà esattamente il
  look di oggi. Le immagini V5 entrano solo con un manifest pubblicato dalla pipeline con stato `ok`. Mai copiare a mano
  le immagini di validazione in `assets/`.

### 2. Cosa è verificato e cosa no

| Punto | Esito | Stato |
|---|---|---|
| Import a `5e83b76` + patch su f20edca | `git apply --check` pulito su un checkout fresco (rifatto il 2026-12-12) | verified |
| `@evolv/avatar-engine` | typecheck ok; vitest 151 passati, 7 saltati, 0 falliti (in serie) | verified |
| `@evolv/mobile` | tsc ok (strict, `noUncheckedIndexedAccess`, tipi react-native 0.88.1 / React 19.3); vitest 61/61 | verified |
| `AvatarLayersSkia.tsx` contro i tipi veri di `@shopify/react-native-skia` 2.14.0 | tsc dell'app ok (pacchetto installato solo nella copia di prova) | verified (solo tipi) |
| `avatar-memory.ts` contro l'oggetto `Skia` e `SkCanvas` veri | `createSkiaDecodeCache(Skia, …)` e `drawPlanLayer(Skia, canvas, …)` compilano | verified (solo tipi) |
| Composizione con i corpi V5 reali (16 busti larghi + 16 figure intere) | §3 | verified (Node + Python, nessun rendering RN) |
| Persistenza della corporatura | 8 + 8 id: `set → save → load` in una nuova sessione; vecchi id migrati e riscritti al salvataggio (`tests/avatar-v5.test.ts`) | verified |
| Motion System | §5; crossfade ora con `timing()` / `duration.exit` di `@/motion` | verified (tsc), a schermo implemented-untested |
| Rendering su iPhone/Android, Hermes, Metro, memoria nativa, Skia vero a runtime | nessun dispositivo né simulatore qui | **non verificato** |

### 3. Corpi V5 reali: allineamento, capelli, vestiti (manifest di PROVA, mai pubblicato)

Script: `scripts/avatar/v5_kit_measure.py` → `v5_kit_check.ts` → `v5_kit_composite.py` (uso in testa a ciascun file).
Il manifest di prova sta solo nella cartella temporanea: il manifest pubblicato allargato in memoria
(`widenRasterManifest`), ogni immagine di validazione registrata come corpo V5 `ok`, la testa = il riquadro testa
della master del busto pubblicata. 128 piani (2 generi × 2 viste × 8 corporature × look), V5 attivo in 128/128.

- **Testa sul busto largo (16/16):** la testa master è a +256 px esatti in ogni busto; con l'affine identità l'errore
  è **0 px** (ricerca ±4 px sul composito reale: spostamento migliore 0,0; differenza media 2,5–2,8 livelli su 255,
  dovuta alla compressione della master WebP).
- **Testa sulla figura intera:** la testa è scalata (uomo 0,43, donna 0,34). Uomo: stessa posizione in tutte le 8
  corporature, errore ≤ 1 px con una sola affine. **Donna: la testa si sposta in verticale tra le corporature**
  (y 317–329 px): con una sola affine per genere l'errore arriva a **6 px** (very-slim 2, slim 1, medium 0, athletic 5,
  muscular 6, curvy 2, full 3, very-full 6). Con **un'affine per corpo** (il contratto la prevede già, campo `head` di
  ogni corpo) l'errore è 0 su 16/16 (composito: spostamento migliore 0,0, differenza media 3,9–4,9). La pipeline deve
  quindi misurare l'affine per ogni corpo della figura intera, non una per genere.
- **Capelli e barba (uomo, `hair_slick`, `beard_short`):** restano sulla testa in tutte le 8 corporature, busto e
  figura intera (stessa affine della testa; controllo visivo dei compositi). **Limite:** in modalità V5 la testa non
  "rappresenta" capelli né barba: i look della master (uomo `crop` + `stubble`, donna `ponytail`) risultano `missing`.
  Ogni acconciatura e barba deve esistere come parte del gruppo testa (oggi: solo slick e barba corta, uomo; nessuna per
  la donna), oppure il contratto deve dare alla testa un campo `depicts` (decisione aperta).
- **Vestiti:** le parti top esistenti (felpa uomo, canotta uomo/donna) non hanno `build`: con un corpo V5 risultano
  `missing` in tutte le corporature e in entrambe le viste, come vuole il contratto (nessun capo disegnato su un corpo
  di larghezza diversa). Si vede solo la maglietta che il corpo indossa già (`depicts.top = "tee"` nel manifest di
  prova). Servono capi disegnati **per corporatura** (8 per genere e per vista). Lo stesso vale per pantaloni, scarpe,
  orologio nella figura intera.
- **Inquadratura del busto:** la cornice resta larga 1024 px sull'asse del viso (x 256–1280). I busti larghi vanno oltre
  (uomo very-slim x 240–1288; donna very-full x 80–1440): **le spalle delle corporature larghe escono dalla cornice**.
  Serve una decisione (cornice più larga per il busto, oppure accettare il taglio).

### 4. Memoria e cambio di corporatura (corpi V5 reali, misure del motore)

| Vista | Look decodificato, tier pieno (MB) | tier md (MB) |
|---|---:|---:|
| busto uomo (corpo + testa + capelli + barba) | 8,15–9,15 | 4,59–5,15 |
| busto donna (corpo + testa) | 7,37–9,26 | 4,15–5,21 |
| figura intera uomo | 6,63–7,74 | 3,73–4,35 |
| figura intera donna | 4,51–5,50 | 2,54–3,10 |

Tutti sotto il budget di un look (16 MB). Al cambio di corporatura cambia **un solo file** (il corpo, 6,4–8,4 MB nel
busto al tier pieno): testa, capelli e barba hanno lo stesso `src` e restano in cache.

Due giri completi delle 8 corporature nella cache LRU del motore:

| Busto, tier | Budget | Picco (MB) | Espulsioni | Decodifiche 1° giro / 2° giro |
|---|---|---:|---:|---:|
| pieno | 48 MB (`low`) | 44,0 (u) / 43,7 (d) | 10 | 11 / **8** (u), 9 / **8** (d) |
| md | 48 MB | 31,9 | 0 | 11 / 0 |
| pieno | 96 MB (`default`) | 56,8 | 0 | 11 / 0 |

Figura intera, tier pieno, 48 MB: picco 44,5 (u) / 33,1 (d), 0 espulsioni. **Sui telefoni `low`, scorrendo tutte le
corporature al tier pieno, la LRU butta ogni volta il corpo che servirà dopo** (8 ridecodifiche nel secondo giro).
Consiglio: nell'editor delle corporature sui telefoni `low` usare il tier md (0 espulsioni, 32 MB), pieno solo per il look
confermato.

Tempo di calcolo del piano a ogni cambio (Node 22, macchina carica; Hermes non misurato): mediana 9–22 µs, 95° percentile
11–34 µs, primo piano 15–78 µs; picchi isolati 0,3–2,7 ms (GC). Il costo vero è la decodifica del corpo, non il piano.
**Prefetch:** `rasterNeighbours(look, ref, "build", ids, 2)` dà le 4 corporature vicine (2 per lato), 1 file ciascuna
(md 3,6–4,1 MB decodificati nel busto, 2,0–3,2 nella figura intera): scaricarle senza decodificarle (`loadLook` già lo
fa), decodificare solo al tocco.

### 5. Motion System dell'app (`docs/design/MOTION.md`, `apps/mobile/src/motion/`, sola lettura)

Corrisponde:
- il crossfade per livello di `AvatarLayers` ora usa `timing()` di `@/motion` (ease-out-expo, native driver tramite
  `USE_NATIVE_DRIVER`) e per default `duration.exit` = 180 ms (il token del cross-fade dei tab); prima aveva
  `Animated.timing` con `useNativeDriver` scritto a mano, che la guida §7 vieta. `AvatarView` passa già
  `crossfadeMs = 0` con Reduce motion;
- anima solo opacità e transform (§6); nessuna dipendenza nuova; niente Reanimated (l'app non lo usa, la guida è su
  `Animated`).

Manca o non combacia:
- **Respiro:** il kit offre `breathLift` (3 px di tela, periodo 4,3 s del motore) come prop statica; guidarla a ogni frame
  con un timer viola §6. Nell'app va usato `<Breathing>` (4600 ms, scala 1,012 + 2 pt, uno per schermata) attorno allo
  stage e `breathLift` lasciato a 0. `AvatarStage.tsx` dell'app ha già un suo loop di respiro scritto a mano: non toccato.
- **Ammiccamento:** la guida ammette solo due loop (respiro e shimmer) e non ha token per il blink; il motore ha le
  finestre (120 ms chiuso, ogni 2,5–5,5 s) ma non esiste arte "occhi chiusi". Prima di attivarlo serve un token / una
  primitiva approvata (e fermarlo con Reduce motion).
- **Cambio di corporatura:** il corpo fa crossfade (180 ms), la testa no (stesso file). Nel busto la testa non si muove.
  Nella figura intera della donna, con affini per corpo, il riquadro della testa salta fino a 12 px di tela (~4 pt)
  mentre il corpo sfuma: da guardare su dispositivo; alternativa: crossfade dell'intero stage.
- `AvatarLayersSkia.tsx` richiede Skia 2.x, che a sua volta richiede `react-native-reanimated` ≥ 4 e
  `react-native-worklets` come dipendenze dell'app e una dev build: fuori dalle regole attuali del Motion System.

### 6. Limiti noti

- Nessun test su dispositivo o simulatore; Hermes e Metro (estensioni `.ts` in `vendor/`) non verificati.
- I corpi V5 sono **immagini di validazione, non di produzione**: QA V5 4 pass / 11 review / 17 fail; si stanno
  rifinendo (V6: polsi, braccia, gambe). Inquadratura e posizione della testa non cambieranno, quindi le misure del §3
  restano valide.
- Con corpi V5 attivi oggi l'app mostrerebbe solo la maglietta del corpo e, per i capelli, solo slick (uomo).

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
| `.src/rn/AvatarLayers.tsx` | `apps/mobile/src/components/avatar/AvatarLayers.tsx` (app version + `breathLift` + V5 `transform`; crossfade through `@/motion` `timing()` / `duration.exit`) | implemented-untested (tsc only; fixed for `noUncheckedIndexedAccess` and moved to the Motion System driver on 2026-12-08) |
| `.src/rn/AvatarEditorV4.tsx` | `apps/mobile/src/components/avatar/AvatarEditorV4.tsx` | implemented-untested (tsc only) |
| `.src/rn/AvatarLayersSkia.tsx` | not applied (needs `@shopify/react-native-skia`, not a dependency of the app) | type-checked in the app (tsc, strict) against `@shopify/react-native-skia` 2.14.0 types installed in the scratch copy only (2026-12-08); never rendered |
| `.src/avatar-memory.ts` | `packages/avatar-engine/src/avatar-memory.ts` (not re-exported by `index.ts`) | verified: app package typecheck (`tsconfig.json`) against the vendored engine at 358b4a5; Node smoke with a fake Skia in the landing; type-checked against the real `Skia` / `SkCanvas` types of @shopify/react-native-skia 2.14.0 (2026-12-08); implemented-untested with real Skia / on device |
| `app-patch.diff` | the change set above on f20edca after `import-engine --ref 358b4a5` (byte-identical after `--ref 5e83b76`, 2026-12-12), excluding `vendor/` (10 files, incl. regenerated `bundledAssets.ts`) | verified: `git apply --check` clean on a fresh f20edca + import (regenerated 2026-12-08 for the Motion System change in `AvatarLayers.tsx`, the only difference) |
| `scripts/avatar/v5_kit_*` (landing only) | not for the app: check of the engine against the real V5 validation images (§3–4 above) | verified |

`.src/` is a dot-folder on purpose: the landing's root `tsc` (`**/*.ts`) skips dot-folders, and these files import
`@evolv/contracts`, `react-native` and the app's `vendor/`, which do not resolve in the landing.

## Steps

```
# in evolv-app, on a new branch from integration/redesign-v2 (verified at f20edca)
node packages/avatar-engine/scripts/import-engine.mjs --from <evolv-landing checkout> --ref 5e83b76
git apply <evolv-landing>/integration/evolv-app/app-patch.diff
node apps/mobile/scripts/gen-avatar-assets.cjs                           # 56 assets (patch already contains the result)
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

On a loaded machine `tests/vendor.test.ts` can hit vitest's 10 s hook timeout while files run in parallel (all tests
still pass): re-run it alone, or the package suite with `npx vitest run --dir tests --no-file-parallelism`.

`--ref 5e83b76` (V6 chest line) was verified with this exact procedure on 2026-12-12 (see "V6" at the top; same
results, same patch). Before that, `--ref 358b4a5` was the landing commit verified on 2026-12-08 (head of
`claude/evolv-avatar-engine-bust1536`: V5 + wide bust + V5 calibrated BUILDS; the commit that regenerated this kit touches only
`integration/**`). Any later commit that touches the vendored `src/avatar-engine/**`, `public/avatar/raster/**` or
`tests/avatar-engine.test.ts` must be re-verified. The previous V4 patch was verified with `--ref 1f3001b` (results kept
below for reference). Then wire `AvatarEditorV4` into the Avatar creation screen (see the app prompt, `FABLE_PROMPT.md`).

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
