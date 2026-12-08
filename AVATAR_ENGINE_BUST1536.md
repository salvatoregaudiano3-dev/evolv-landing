# EVOLV — Motore avatar: busto 1536×1536, ritaglio intelligente, cache LRU, caricamento selettivo

_Ramo `claude/evolv-avatar-engine-bust1536` (da `claude/evolv-avatar-25d-v03` @ fb6d64a) · dicembre 2026 · ramo sperimentale, non unito a main._

Legenda: **[Certo]** = misurato o provato qui (Node 22, test automatici). **[Probabile]** = calcolato con il motore su dimensioni stimate da misure reali. **[ipotesi]** = stima da verificare. **Nessun dato di questo documento è misurato su un telefono**: qui non ci sono dispositivi, simulatori né Skia. I tempi sono di Node su questa macchina, con la CPU occupata da altri processi.

## 1. In sintesi

- **Decisione del product owner applicata al motore.** La tela del busto passa da 1024×1536 a 1536×1536: 256 px di margine a sinistra e a destra. La testa ha gli stessi pixel e la stessa dimensione. Tutto ciò che vive nel busto si sposta di +256 px in x. La figura intera resta 1024×2048. Il volto è il ritaglio centrale del busto (x 256–1280), non una terza tela. **[Certo]**
- **Tutto passa dal manifest.** La tela di ogni vista, l'`origin` (dove sta lo spazio testa) e il `box` della base (ritaglio) sono campi del manifest. **Un manifest precedente produce piani identici byte per byte**: un test confronta l'impronta di 287 piani con quella calcolata sul motore di fb6d64a. **[Certo]**
- **L'inquadratura del busto è corretta.** Prima era larga quanto la tela: a 1536 la testa sarebbe apparsa a 2/3. Ora è una cornice fissa di 1024 px centrata sull'asse del viso. Dimensione della testa e posizione degli occhi nella cornice sono identiche (scarto 0 px, test a ≤ 0,5 px). **[Certo]**
- **Memoria.** Senza ritaglio un look tipico maschile passa da 10,9 a 14,0 MB decodificati (15,7 MB con capi larghi quanto la tela). **Con il ritaglio intelligente resta a 10,9 MB con l'arte attuale spostata, e circa 11,7 MB con l'arte larga stimata.** Il budget di un look (16 MB) resta valido. **[Certo]** per le prime due cifre, **[Probabile]** per l'arte larga.
- **Il manifest pubblicato resta 1024×1536.** Le basi del busto attuali sono tagliate ai bordi della tela: vanno rigenerate sotto la mascella prima di pubblicare un manifest largo (`AVATAR_BODY_V4.md` §3.2). Questo ramo prepara motore e pipeline; non rigenera immagini.

## 2. Motore (`src/avatar-engine/`)

| Punto | Prima | Ora |
|---|---|---|
| Tela del busto | costante `BUST` 1024×1536 (`raster.ts:297`) | `bustCanvasOf(manifest)`: dalle master del manifest; `RASTER_DECODED_BYTES`, riquadro di riserva e `chooseTier` la leggono da lì |
| Inquadratura busto (`rasterFrame`) | larga quanto la tela, x = 0 | larga `BUST_FRAME_W` = 1024, centrata su `top` (asse del viso), limitata alla tela. Su 1024 il limite è [0, 0]: stessa stringa di prima |
| Volto | inquadratura da ancore | invariata (le ancore si spostano); `rasterViewCrop("face")` = [256, 0, 1024, 1536] sulla tela larga, [0, 0, 1024, 1536] sulla precedente |
| Base della vista | sempre a tela intera | `views[v].box` facoltativo: la base è disegnata e contata al suo ritaglio |
| Spazio testa | implicito | `views.bust.origin` facoltativo, [256, 0] sulla tela larga |
| Piano raster (`RasterPlan`) | il `transform` V5 si perdeva | `transform` facoltativo sui livelli del gruppo testa (assente sui livelli V4: piani V4 invariati) |
| Riquadro occhi (`colour.ts`) | coordinate busto fisse | `EYE_BOX_HEAD_SPACE` + `derivedColourLayers(g, slot, origin)` |
| Schema (`asset-schema.ts`) | `VIEW_CANVAS.bust` 1024×1536 | 1536×1536 come obiettivo; `LEGACY_BUST_CANVAS`, `FACE_VIEW` (ritaglio del busto), `BUDGET_CANVAS`; `FULL_VIEW_FACTOR` resta 4/3 (non si inverte a 8/9); `budgetFactor()` per classe |

Nuovo modulo `bust-canvas.ts`, puro (niente DOM, Node o I/O):
- `widenRasterManifest(manifest)`: porta un manifest precedente sulla tela larga **senza toccare un file**. Sposta master, ancore, parti, teste, corpi del busto, occhi chiusi e livelli derivati; ricalcola le affini `head`: figura intera `T·S⁻¹` (e −= 256·a, f −= 256·b), busto `S·T·S⁻¹`. Rifiuta un manifest già largo.
- `contentBox` / `contentBoxRGBA` / `alignBox`: riquadro stretto del contenuto non trasparente, sulla griglia di 4 px (il tier md, × 0,75, resta intero). `boxDecodedBytes`, `onCropGrid`.
- `shiftAffine`, `shiftBox`, `headSpaceOrigin`.

Altre aggiunte: `rasterNeighbours()` (raster.ts), `neighbourIndices()` e `progressivePeakBytes()` (loading.ts), `createDecodeCache(…, { device })` con `peakBytes` e `decodes` nelle statistiche (render-plan.ts).

Il file `catalog.ts` (BUILDS) non è stato toccato.

## 3. Pipeline (`scripts/avatar/`)

- **`bust_canvas.py`** (nuovo): stesse regole del modulo TS (`widen_masters`, `widen_manifest`, `content_box`, `pad_to_canvas`, `shift_affine`). **[Certo]** per i test sintetici.
- **`build_parts.py`**: la tela del busto e il tier md si leggono da `masters.json` (`prepare_masters`). Su una vista larga la base pubblicata è **ritagliata al contenuto** (`box` nel manifest); la copia a tela intera, che servono miniature e QA, sta con gli altri livelli non ritagliati (`art/avatar/layers/…`). Con `masters.json` attuale (1024×1536) l'output non cambia.
- **`import_batch.py`**: `VIEW_CANVAS.bust` = 1536×1536 come obiettivo; quando la master esiste vale la sua tela (`view_canvas`). Un file 1024×1536 importato su un busto largo viene messo nello spazio testa (+256) con un avviso: i lati restano trasparenti e le corporature larghe vanno rigenerate.
- **`views.py`**: valida `origin` (griglia di 4 px, spazio testa dentro la tela). **`validate.py`**: la base si controlla al suo `box`; i budget dei file crescono di 1,5 solo per base e capi larghi su tela larga (la testa non cresce). **`qa.py`**: legge la base non ritagliata.
- **`AVATAR_V5_CONTRACT.md` §1**: tela del busto dal manifest, campi `origin` e `box`, regola delle affini.

**Non fatto (di proposito):** non ho cambiato `masters.json` né rigenerato il manifest o le immagini. Per passare davvero a 1536 servono le basi rigenerate (§7).

## 4. Memoria e prestazioni

Script: `node --experimental-strip-types scripts/avatar/bench_memory.ts --write` (riscrive la sezione qui sotto). I byte vengono dal motore stesso (`composeRaster` → `rasterRenderPlan`), quindi sono esatti per i riquadri dati. Cosa è stimato:
- nessuna immagine "occhi chiusi" è pubblicata: ne uso una sintetica della misura della zona occhi **[ipotesi]**;
- nello scenario C2 la larghezza della base e dei capi è quella del petto misurata sulle guide 1536 (uomo medium 1 164 px; donna medium 994 px, interpolata tra 829 e 1 158) **[Probabile]**;
- in B2 i capi sono larghi quanto la tela: è il caso peggiore dell'audit **[ipotesi]**.

<!-- bench:start -->
- **A** [Certo]: 1024×1536 attuale (manifest pubblicato)
- **B1** [Certo] (aritmetica dei byte): 1536×1536 senza ritaglio: base estesa a tutta la tela, capi come oggi
- **B2** [Certo] l'aritmetica, [ipotesi] la larghezza dei capi: 1536×1536 senza ritaglio, capi larghi quanto la tela
- **C1** [Certo]: 1536×1536 con ritaglio intelligente, arte attuale spostata (+256)
- **C2** [Probabile]: 1536×1536 con ritaglio intelligente, arte larga (larghezza del corpo misurata sulle guide)

| Scenario | Look | Livelli | Decodificato piena (MB) | Decodificato md (MB) | Picco progressivo md+piena (MB) | Look in 48 MB (piena / md) | Look in 96 MB (piena) | Calcolo del piano (µs, compose + 2 piani) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| A | uomo: base, capelli, barba, felpa, occhi, ammiccamento | 6 | 10.88 | 6.12 | 16.99 | 4 / 7 | 8 | 72 |
| A | uomo: canotta (base scoperta), capelli, barba, occhi, ammiccamento | 6 | 5.76 | 3.24 | 9.00 | 8 / 14 | 16 | 47 |
| A | donna: canotta (base scoperta), occhi, ammiccamento | 4 | 4.68 | 2.63 | 7.31 | 10 / 18 | 20 | 36 |
| A | donna: look della master (base, occhi, ammiccamento) | 3 | 6.44 | 3.62 | 10.07 | 7 / 13 | 14 | 25 |
| B1 | uomo: base, capelli, barba, felpa, occhi, ammiccamento | 6 | 14.02 | 7.89 | 21.91 | 3 / 6 | 6 | 38 |
| B1 | uomo: canotta (base scoperta), capelli, barba, occhi, ammiccamento | 6 | 5.76 | 3.24 | 9.00 | 8 / 14 | 16 | 17 |
| B1 | donna: canotta (base scoperta), occhi, ammiccamento | 4 | 4.68 | 2.63 | 7.31 | 10 / 18 | 20 | 25 |
| B1 | donna: look della master (base, occhi, ammiccamento) | 3 | 9.59 | 5.39 | 14.98 | 5 / 8 | 10 | 13 |
| B2 | uomo: base, capelli, barba, felpa, occhi, ammiccamento | 6 | 15.73 | 8.85 | 24.58 | 3 / 5 | 6 | 17 |
| B2 | uomo: canotta (base scoperta), capelli, barba, occhi, ammiccamento | 6 | 15.54 | 8.74 | 24.28 | 3 / 5 | 6 | 24 |
| B2 | donna: canotta (base scoperta), occhi, ammiccamento | 4 | 13.96 | 7.85 | 21.82 | 3 / 6 | 6 | 13 |
| B2 | donna: look della master (base, occhi, ammiccamento) | 3 | 9.59 | 5.39 | 14.98 | 5 / 8 | 10 | 11 |
| C1 | uomo: base, capelli, barba, felpa, occhi, ammiccamento | 6 | 10.88 | 6.12 | 16.99 | 4 / 7 | 8 | 26 |
| C1 | uomo: canotta (base scoperta), capelli, barba, occhi, ammiccamento | 6 | 5.76 | 3.24 | 9.00 | 8 / 14 | 16 | 16 |
| C1 | donna: canotta (base scoperta), occhi, ammiccamento | 4 | 4.68 | 2.63 | 7.31 | 10 / 18 | 20 | 27 |
| C1 | donna: look della master (base, occhi, ammiccamento) | 3 | 6.44 | 3.62 | 10.07 | 7 / 13 | 14 | 18 |
| C2 | uomo: base, capelli, barba, felpa, occhi, ammiccamento | 6 | 11.65 | 6.55 | 18.20 | 4 / 7 | 8 | 16 |
| C2 | uomo: canotta (base scoperta), capelli, barba, occhi, ammiccamento | 6 | 8.62 | 4.85 | 13.46 | 5 / 9 | 11 | 13 |
| C2 | donna: canotta (base scoperta), occhi, ammiccamento | 4 | 6.57 | 3.70 | 10.27 | 7 / 12 | 14 | 11 |
| C2 | donna: look della master (base, occhi, ammiccamento) | 3 | 5.87 | 3.30 | 9.17 | 8 / 14 | 16 | 11 |

**Sessione editor (cache LRU, budget 48 MB, tutte le opzioni illustrate di capelli, barba, top e occhi, entrambi i generi, look senza ammiccamento):**

| Scenario | Look più pesante a schermo (MB) | Picco della cache (MB, budget 48) | Decodifiche | Espulsioni |
|---|---:|---:|---:|---:|
| A | 9.76 | 26.84 | 23 | 0 |
| B1 | 12.91 | 33.14 | 23 | 0 |
| B2 | 14.62 | 47.74 | 23 | 3 |
| C1 | 9.76 | 26.84 | 23 | 0 |
| C2 | 10.53 | 31.79 | 23 | 0 |
<!-- bench:end -->

**Come leggere la tabella.**
- **Senza ritaglio (B1, B2)** il costo cresce dove la base o il capo coprono la tela: +29 % sul look maschile tipico (14,0 MB), fino a 15,7 MB con capi larghi. È al limite del budget di un look (16 MB) e il caricamento progressivo (md + piena insieme) arriva a 22–25 MB. **[Certo]** (aritmetica sui riquadri).
- **Con il ritaglio (C1, C2)** la base costa quanto il suo contenuto, non quanto la tela. Con l'arte attuale spostata il costo è identico al busto 1024 (test automatico). Con l'arte larga stimata il look maschile tipico sale a circa 11,7 MB (+7 %) e alcuni look femminili scendono, perché anche la base 1024 aveva margini trasparenti. **[Probabile]**
- **Telefoni deboli (48 MB):** 4 look maschili tipici in memoria con il ritaglio, 3 senza. **[Certo]** per il conto, **[Probabile]** per l'effetto sull'app.
- **Tempo di calcolo del piano:** decine di microsecondi per look su Node; trascurabile rispetto alla decodifica delle immagini. Non misurato su Hermes. **[Certo]** solo per Node.

## 5. Ottimizzazioni

**a. Ritaglio intelligente dei livelli trasparenti.** Le parti erano già ritagliate dalla pipeline; restavano a tela intera le basi delle master. Ora:
- `contentBox` (TS) e `content_box` (Python) danno il riquadro stretto sulla griglia di 4 px;
- `build_parts.py` ritaglia la base delle viste larghe e scrive `box` nel manifest;
- il motore conta i byte decodificati sul riquadro (`rasterDecodedBytes`, `rasterRenderPlan`), mai sulla tela.

Risparmio sul look maschile tipico a 1536: da 14,0 a 10,9 MB con l'arte attuale (−22 %), da 15,7 a circa 11,7 MB con l'arte larga stimata (−26 %).

**b. Cache LRU con budget in byte.** `createDecodeCache` esisteva già (LRU per byte e per voci, livelli a schermo mai espulsi, `release` una sola volta). L'ho esteso invece di duplicarlo:
- `device: "low" | "default"` → 48 / 96 MB (`MEMORY_BUDGET`);
- statistiche `peakBytes` e `decodes`, per misurare un caricamento reale.

Test: ordine LRU, livelli fissati mai espulsi, `dispose` una sola volta per immagine (anche con oggetti tipo SkImage). **[Certo]**

**c. Caricamento selettivo.**
- Si decodificano solo i livelli del look corrente.
- I vicini dell'opzione scelta (al massimo 2 per lato, i più vicini prima) si scaricano in md **senza decodificarli** (`rasterNeighbours` → `planLoading`).
- Il tier md viene prima, il tier pieno solo quando `chooseTier` lo chiede.

Test di sessione: tutte le opzioni illustrate dei due generi e 3 corporature su 8 di un busto V5 sintetico, con budget 48 MB:
- la cache non supera mai il budget, se non per il look a schermo;
- si decodificano solo i 3 corpi visitati, e non si scaricano mai tutte le varianti. **[Certo]**

## 6. React Native + Skia

| Controllo | Esito |
|---|---|
| Nessuna API DOM, Node o non disponibile in Hermes (`structuredClone`, `performance`, `Image`, `Buffer`, timer…) nei moduli usati dal renderer | **[Certo]** scansione statica (test) + typecheck con `lib: ES2022` senza DOM né Node |
| Ogni livello del piano → `drawImageRect(image, src = immagine intera del tier, dst = box)`; dimensioni del tier intere; `decodedBytes` = larghezza × altezza × 4 della SkImage | **[Certo]** su tutti i livelli, tela precedente e larga, due tier |
| Affini del gruppo testa → `Skia.Matrix` 3×3 (`toMatrix3`): stessi angoli del riquadro del motore | **[Certo]** a 1e-9 |
| La cache LRU possiede le SkImage: `dispose()` una sola volta, mai mentre sono a schermo | **[Certo]** con un oggetto finto che imita SkImage |
| Rendering reale su iOS/Android, memoria nativa di Skia, tempi di decodifica | **Non verificato**: nessun dispositivo qui |
| Comportamento di `useImage` di Skia insieme alla cache del motore (doppia cache) | **Non verificato** [ipotesi]: vedi kit, §7 |

## 7. Rischi aperti e decisioni

**Rischi**
1. **Basi da rigenerare.** Le master attuali finiscono a x = 256 e x = 1280 con un taglio dritto. Pubblicare un manifest largo con l'arte attuale mostrerebbe spalle tagliate. Bisogna rigenerare le basi sotto la mascella; capi larghi (felpa) compresi.
2. **Inquadratura centrata su `top`.** È esatta se l'ancora `top` delle nuove master sta sull'asse del viso (come oggi: x = 512 nello spazio testa). Se la si rimisura di qualche pixel, la cornice si sposta di altrettanto.
3. **Doppia cache nell'app.** Se l'app usa `useImage` di Skia per ogni livello **e** la cache del motore, la memoria raddoppia. Il kit propone un solo punto di decodifica.
4. **Picco del caricamento progressivo.** Anche con il ritaglio md + piena insieme arrivano a circa 18 MB sul look tipico. Conviene liberare la copia md appena la piena è decodificata.
5. **`app-patch.diff` rigenerato (2026-12-08)** su una copia di prova di evolv-app f20edca con import `--ref 68bee0e`: typecheck e test dell'app verdi (dettagli in `integration/evolv-app/README.md`). Restano non provati dispositivo, Skia vero e Hermes.

**Decisioni per il product owner**
1. Approvare la **rigenerazione delle basi del busto a 1536** (sotto la mascella, per corporatura) prima di pubblicare un manifest largo.
2. Confermare che la **cornice del busto resta larga 1024** (stessa testa di oggi). Non si vedono i lati del busto largo, a meno di un'inquadratura "busto largo" separata.
3. Confermare il **budget di un look a 16 MB** e il budget di 48 MB per i telefoni deboli, oppure fissarne altri dopo una misura su dispositivo.
