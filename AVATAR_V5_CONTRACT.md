# EVOLV — Contratto V5: testa e corpo indipendenti (manifest, motore, pipeline)

_Dicembre 2026. È l'interfaccia condivisa tra la pipeline Python (`scripts/avatar/`) e il motore TypeScript (`src/avatar-engine/`). Piano: `AVATAR_INCLUSIVE_PLAN.md` §2.2, §6 (E1–E4)._

Ogni campo nuovo è **facoltativo**. Un manifest senza questi campi produce **esattamente** la composizione V4: master busto con testa e corpo insieme, parti sopra.

## 1. Manifest (`RasterManifest.masters[g]`)

```ts
masters[g].heads?: Record<string, {      // chiave `${preset}~${tone}`, es. "p01~warm"
  src: string;                           // livello testa sulla tela BUSTO (dal manifest: 1536×1536, o 1024×1536
                                         // nei manifest precedenti), ritagliato a `box`
  box: number[];                         // [x,y,w,h], multipli di 4; tier md = box × 0,75
  preset: string;                        // "p01".."p08" (face-presets.ts)
  tone: string;                          // id del tono del catalogo (porcelain … deep)
  status: "ok" | "experimental" | "needs-fix" | "derived";
  anchors: Record<string, number[]>;     // eyeL, eyeR, top, chin, earL, earR (px busto)
}>;

masters[g].views.bust.canvas: number[]  // 1536×1536 (tela larga, dic. 2026) oppure 1024×1536 (manifest precedenti)
masters[g].views.bust.origin?: number[] // [dx, dy]: dove sta lo spazio testa 1024×1536 sulla tela; tela larga [256, 0].
                                         // Assente = [0, 0] (manifest precedenti: identici byte per byte).
masters[g].views[view].box?: number[]   // ritaglio della base sul suo contenuto (bordi trasparenti tolti, griglia 4 px);
                                         // assente = la base copre tutta la tela
masters[g].views[view].v5?: true          // vista senza master V4 (registrata da una base V5, es. la figura intera
                                         // prima delle master V4): esiste per il motore solo se ha corpi ammessi
masters[g].views[view].bodies?: Record<string, {  // chiave: id corporatura, oppure `${build}~${tone}`
  build: string;                         // id corporatura (very-slim … very-full)
  tone: string;                          // tono della pelle del corpo
  src: string; box: number[];            // corpo sulla tela della vista: la base SENZA la sua testa
                                         // (alfa 0 sopra la linea della mandibola, collo conservato, bordo sfumato)
  head: number[];                        // affine [a,b,c,d,e,f] (ordine SVG matrix): px busto → px della vista
                                         // x' = a·x + c·y + e ; y' = b·x + d·y + f
                                         // coordinate continue: il centro del pixel (i, j) è (i+0,5, j+0,5)
  anchors: Record<string, number[]>;     // full: neck, shoulderL/R, waist, wristL/R, kneeL/R, ankleL/R, ground
                                         // bust: neck, shoulderL/R
  status: "ok" | "experimental" | "needs-fix";
  depicts?: Record<string, string>;      // capi che la base minima indossa già: m e f { top: "tank" }
                                         // (canotta / reggiseno sportivo) → opzione funzionante senza livello aggiuntivo
}>;
```

- **Parti:** il record `ManifestPart` non cambia.
  - I capi per corporatura usano il campo `build`, che esiste già, nella propria vista (`bust` o `full`).
  - Le parti del **gruppo testa** sono registrate sulla vista `bust` e valgono per tutte le viste.
  - Il gruppo testa comprende i livelli `hairBack`, `ears`, `head`, `eyes`, `lidL`, `lidR`, `eyesClosed`, `brows`, `nose`, `lips`, `beard`, `hairFront`, `headAcc`.
- **Livelli derivati** (`derived`) **e occhi chiusi** (`blinks`) del busto fanno parte del gruppo testa allo stesso modo.
- **Tela del busto 1536×1536** (`AVATAR_ENGINE_BUST1536.md`). Un solo spazio testa: la tela del busto. Sulla tela larga
  tutto ciò che vive nel busto (master, ancore, teste, parti della testa, occhi chiusi, livelli derivati, corpi del busto)
  sta a +256 px in x rispetto ai manifest precedenti; le affini `head` dei corpi della figura intera leggono px busto,
  quindi `e −= 256·a`, `f −= 256·b` (busto → busto: `S·T·S⁻¹`). La vista **volto** è il ritaglio centrale del busto
  (x 256–1280), non una terza tela. La figura intera resta 1024×2048. Mescolare nello stesso manifest master larghe e
  parti a 1024 non è ammesso: si migra tutto (`widenRasterManifest` / `bust_canvas.widen_manifest`).

## 2. Regola di composizione (motore)

Per la vista `v`, il genere `g` e il config `c`:

1. **Tono:** `tone` = id del tono del catalogo il cui hex è esattamente `c.skin`. Un hex fuori catalogo non attiva la modalità V5.
2. **Preset:** `preset` = `presetOf(c)?.id`.
3. **Selezione** `head` e `body`:
   - `head` = `heads[`${preset}~${tone}`]`;
   - `body` = `bodies[`${c.build}~${tone}`]`, altrimenti `bodies[c.build]`, ma quest'ultimo solo se il suo `tone` è uguale a `tone`.
4. **Attivazione:** la **modalità V5** si attiva solo se la vista ha `bodies` e se `head` e `body` esistono con stato ammesso.
   - Lo stato ammesso è `ok` (più `derived` per le teste).
   - Con l'opzione del motore `{ experimental: true }` (solo dev / laboratorio) è ammesso anche `experimental`.
   - Altrimenti si usa la composizione V4 invariata.
   - Se la vista ha `bodies` ma non per la corporatura scelta, il motore riporta `missing: build` e non disegna un corpo diverso spacciandolo per quello scelto.
5. **Livelli in modalità V5:**
   - `base` = `body` (nessuna trasformazione);
   - capi e accessori del corpo della vista `v`: **solo** parti con `build === c.build`. Un capo senza versione per quella corporatura risulta `missing`. La "base ridotta" V4 (`part.base`) non si applica;
   - `head` = livello testa (`id: "head"`, con `transform: body.head`);
   - parti del gruppo testa dalla vista `bust` (capelli, barba, accessori della testa, colore occhi derivato), ognuna con `transform: body.head`;
   - `blink` dal busto, con la stessa trasformazione.
6. **Vista solo V5** (`v5: true`): `rasterHasView` è falso finché la vista non ha corpi con stato ammesso, quindi un lotto solo `experimental` non apre mai la figura intera nello studio pubblico. Nel laboratorio, se la selezione V5 non si attiva (per esempio un preset senza testa), il motore elenca in `missing` le chiavi non soddisfatte (`face`, `skin`, `build`): la testa generata della base non passa mai per il viso scelto.
7. **Ordinamento:** `RASTER_LAYER_ORDER` invariato. La trasformazione cambia solo la posizione, non l'ordine.

`RasterLayer` riceve `transform?: [a,b,c,d,e,f]`: l'immagine si disegna nel suo `box` in coordinate busto, poi si applica l'affine alla tela della vista. I tier `md` cambiano solo la risoluzione del file, non le coordinate.

**Renderer:**
- Web (`RasterAvatar`): `transform="matrix(a b c d e f)"` o l'equivalente CSS.
- React Native (`AvatarLayers`, kit): trasformazione dello stile. È implementata ma non provata su dispositivo finché nessuno la prova.

## 3. Pipeline (importatore e build)

- **E1:** la vista `full` accetta tele 1:2 e 2:3.
  - **1:2:** riscalatura uniforme a 1024 di larghezza.
  - **2:3:** riscalatura uniforme a 1024 × 1536, poi 256 righe trasparenti sopra e sotto per arrivare a 1024 × 2048.
  - Mai deformare. Il report indica "padded from W×H".
- **Riferimento V5 (testa p01 con capelli corti):** si salva come nuovo file (`art/avatar/masters/{g}_bust_head_p01.webp`). **Le master originali non si toccano né si eliminano.**
- **Trasformazione `head`:**
  - **busto:** registrazione per similitudine della faccia della base sulla testa di riferimento (di solito quasi l'identità);
  - **figura intera:** stima iniziale della scala dalla larghezza della testa nell'alfa, poi registrazione per similitudine (`align.py`) della testa di riferimento ridotta sulla testa della base.
- **Ancore del corpo:** calcolate dalla silhouette e sovrascrivibili a mano in `masters.json`.
- **Parti V5** (capi per corporatura, capelli del lotto): QA `needs-fix` con il motivo `experimental (V5): awaiting a favourable lab verdict (v5_lab.py --promote)`. Il motore pubblico non le mostra; quello di laboratorio le accetta solo se è l'unico motivo. Nella composizione V4 le parti per corporatura di una vista con `bodies` non si disegnano mai sulla master V4.
- **Promozione:** `v5_lab.py --promote` richiede T4 `pass` su busto e figura intera con un lotto reale; il lotto sintetico (`art/avatar/v5/SYNTHETIC`) non promuove mai. T5 si misura solo sulla donna.
- **Stato:** tutto ciò che arriva dal lotto sperimentale entra come `experimental`. Passa a `ok` solo con QA `ok` **e** verdetto favorevole del test di laboratorio pertinente (`scripts/avatar/reports/v5/verdicts.json`).
- **Identità:** senza dati V5, `build_parts.py --post` produce gli stessi byte di oggi.
