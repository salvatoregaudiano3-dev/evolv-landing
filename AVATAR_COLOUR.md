# AVATAR_COLOUR — sistema colore realistico e separazione dei tratti del volto (V4-B, dicembre 2026)

_Documento operativo. Misure riproducibili:_
- `python3 -I scripts/avatar/colour.py study` → `scripts/avatar/reports/colour/` (`colour_study.json`, fogli di confronto `.webp`, livelli derivati in `derived/` + `derived.json`), ~1 min;
- `python3 -I scripts/avatar/face_split_study.py` → `scripts/avatar/reports/face_split/` (`metrics.json`, `verdict.json`, fogli `.webp`), ~2 min;
- test: `python3 -I -m unittest discover -s scripts/avatar/tests -p test_colour.py`, `node --test --experimental-strip-types tests/avatar-colour.test.ts` (incluso in `npm test`).

Tutto è calcolato **dalle master approvate** (`art/avatar/masters/*`, `art/avatar/layers/m/hair_slick.webp`). Nessuna immagine è inventata: un colore "derivato" è un ricolore misurato di un render approvato, etichettato `status: "derived"` con le sue metriche QA; un colore che non supera le soglie **non viene emesso** e resta "serve un render".

Colore: CIELAB D65, differenze CIEDE76 (soglia di percezione ~2,3). La luminanza si cambia solo con un **guadagno moltiplicativo** (texture, anello limbare e ombre mantengono il contrasto relativo); la cromia va verso il bersaglio mantenendo la variazione propria del render; i pixel fuori gamut perdono cromia (bisezione) invece di essere tagliati per canale.

## 1. Riepilogo

| Asse | Obiettivo | Esito | Realizzato oggi |
|---|---|---|---|
| **Occhi** | 8 colori | **Pronto per la produzione** | 7 livelli derivati per genere + il marrone renderizzato = 8/8 |
| **Capelli** | 12 colori | **Non derivabile** (né famiglia scura né chiari) | solo il colore della master (m espresso: crop + slick; f "darkbrown": ponytail) |
| **Sopracciglia** | seguono i capelli | maschera OK, colore non derivabile (segue i capelli) | nessuno |
| **Pelle** | 10 toni | **Confermato: un render per tono** | 1 tono per genere (m warm, f beige) |
| **Capi** | antracite/navy/oliva… | graphite e navy **candidati**; oliva/charcoal/stone/ivory no | nessuno (manca maschera capo + passo derive) |
| **Volto** | tratti separabili? | **No**: preset di volto coerenti; solo colore occhi (e sopracciglia) separabili | — |

## 2. Occhi (8 colori) — pronto per la produzione

**Maschera automatica** (per master, `colour.py`):
1. *Rilevamento*: operatore integro-differenziale (Daugman) sugli **archi laterali** dell'iride (palpebre coprono sopra/sotto), attorno alle ancore `eyeL`/`eyeR` di `masters.json`, con **raggio unico** per i due occhi (stessa persona; evita che un bordo di palpebra vinca da un lato). m: centri (443,2; 442,3) e (597,2; 440,3), r 13,6 px; f: (440,9; 503,3) e (606,9; 500,3), r 15,5 px.
2. *Peso*: disco sfumato 1,5 px; seme statistico sull'anello inferiore dell'iride (sempre visibile); esclusi per luminanza i **riflessi speculari/catchlight** (erosi di 1 px: l'alone resta intatto), nella metà inferiore anche palpebra/linea d'acqua/sclera; esclusi per cromia i pixel lontani dall'iride (pelle, sclera, ciglia); **palpebra superiore tagliata geometricamente** sulla linea delle ciglia (riga più scura per colonna, mediana su 5 colonne); pupilla esclusa (nera).
3. *Ricolore*: L* × (L* bersaglio / L* campione renderizzato), a\*b\* = tinta del bersaglio con il rapporto render/campione, variazione propria scalata. Anello limbare e fibre restano (guadagno moltiplicativo).

**Livelli derivati**: un WebP lossless per colore e genere, ritaglio allineato alla master (m `x 426, y 423, 188×36`; f `x 422, y 481, 204×41`, ~2 KB ciascuno), RGB = colore pieno, A = peso. Si compone `source-over` sopra la base, **sotto** palpebre chiuse/capelli/accessori del viso.

| Colore | m: corr. L / σL rapp. / gamut % / ΔE ottenuto | f: corr. L / σL rapp. / gamut % / ΔE ottenuto | Esito |
|---|---|---|---|
| darkbrown | 0,970 / 0,65 / 0 / 0,83 | 0,950 / 0,61 / 0 / 0,92 | derivato |
| brown | — renderizzato — | — renderizzato — | render |
| amber | 0,989 / 1,58 / 3,7 / 1,57 | 0,987 / 1,65 / 0 / 1,53 | derivato |
| hazel | 0,991 / 1,50 / 0 / 1,46 | 0,989 / 1,57 / 0 / 1,33 | derivato |
| green | 0,990 / 1,48 / 13,6 / 2,68 | 0,988 / 1,55 / 0,6 / 2,12 | derivato |
| blue | 0,988 / 1,52 / 29,4 / 4,58 | 0,986 / 1,60 / 12,8 / 3,37 | derivato (m: blu meno saturo del campione) |
| grey | 0,983 / 1,79 / 0 / 2,05 | 0,980 / 1,90 / 0 / 2,09 | derivato |
| black | 0,953 / 0,60 / 0 / 1,40 | 0,919 / 0,55 / 0 / 1,50 | derivato |

Per tutti: **ΔE fuori maschera = 0,000** (max), **ΔE sui catchlight = 0,00**, pixel bruciati (255) = 0 %. Soglie (`EYE_QA`): fuori maschera ≤ 0,05; catchlight ≤ 0,5; correlazione L ≥ 0,90; σL rapporto 0,5–2,0 (il guadagno di luminanza scala il contrasto per costruzione); bruciati ≤ 0,5 %; ΔE tra colore ottenuto e atteso ≤ 10. "gamut %" = pixel il cui croma è stato ridotto per restare in sRGB (non tagliati).

**Controllo visivo** (`reports/colour/eyes_{m,f}.webp`, ingrandimenti 5–7× durante lo sviluppo): nessuna sbavatura su palpebre, ciglia o sclera dopo il taglio geometrico della palpebra; i catchlight restano bianchi; resta un alone caldo vicino alla pupilla (plausibile: eterocromia centrale). Limite: sull'occhio destro m una piccola zona in ombra sotto la palpebra resta leggermente calda.

## 3. Capelli (12 colori) e sopracciglia — non derivabili

**Maschere**: master = opaco, scuro (L* 40→28) **e poco saturo** (C* 17→11: la pelle in ombra all'attaccatura è scura ma satura), sopra le sopracciglia o fuori dall'ovale del viso; parte `hair:slick` = ogni pixel opaco scuro. Una prima maschera senza vincolo di cromia sconfinava sulla fronte (visibile nei fogli): scartata.

**Scoperta chiave**: le due master hanno campioni di catalogo diversi (m espresso `#2E2019`, f darkbrown `#3D2A1E`, ΔE 6,7) ma **misurano lo stesso colore** (media regione m `#261D19`, f `#241D19`; bande di luminanza ΔE 1,02). Quindi:
- una tinta guidata dal campione sbaglia: m→f 5,70 (max 8,51), f→m 4,03 (max 5,95) di ΔE medio per banda contro il render reale; la variante additiva 6,5/5,8 (e 29 % di pixel tagliati);
- una tinta calibrata sulla **media misurata** (il metodo usato da `derive()`) fa 2,08 / 2,39 (max 4,3 / 4,6): **peggio che non tingere (1,02)** e oltre la soglia 2,3 in una direzione. La sola coppia di render disponibile non può validare una tinta scura: i due render sono lo stesso colore.
- la misura è **fragile**: con la maschera che sconfinava sulla fronte la stessa validazione dava 1,56 / 1,89 (sotto soglia). Una decisione che cambia segno con la maschera non è pronta per la produzione.

| Colore | L* | ΔE dalla media misurata (m crop / f ponytail / m slick) | Esito |
|---|---|---|---|
| jet | 4,0 | 10,8 / 9,9 / 9,2 | render (troppo lontano; σL 6,5 → 1,8) |
| black | 9,2 | 5,1 / 3,9 / 3,3 | render (vicino, ma validazione fallita; visivamente plausibile, vedi foglio) |
| espresso | 13,7 | 5,0 / 3,9 / 4,0 | m: **renderizzato**; f: render |
| darkbrown | 19,0 | 10,3 / 10,1 / 10,6 | f: **renderizzato** (etichetta; misura come espresso); m: render |
| brown, chestnut | 28–33 | 21–29 | render (L* > 25) |
| auburn, copper | 32–43 | 37–48 | render (gamut 16–38 %, ciocche bruciate/ottone nei fogli) |
| ash, sand, platinum, silver | 59–84 | 48–73 | render (σL 6,6 → 25–30: rumore amplificato, riflessi bianchi) |

Soglie (`HAIR_QA`): validazione ≤ 2,3; ΔE dalla media misurata ≤ 7; L* ≤ 25; bruciati ≤ 0,5 %; gamut ≤ 5 %. **Sopracciglia**: maschera dalle ancore (riquadri sopra gli occhi, più scuri e meno saturi della pelle locale, mai sotto `eye − 0,2·io`), tinta = stessa trasformazione dei capelli. Funziona tecnicamente ma, poiché nessun colore capelli passa, **nessun colore di sopracciglia è derivato**.

Per sbloccare la famiglia scura servono **due render reali davvero diversi** (es. un render "jet" della stessa master): con quelli si ripete la validazione (`hair_validation`) e, se passa, `derive()` emette i livelli senza altre modifiche. I colori chiari restano render.

Nota per il catalogo: f è etichettata "darkbrown" ma misura come espresso. Correggere `depicts.hairColor` o considerare i due colori un'unica opzione renderizzata è una decisione del proprietario del catalogo (non modificato qui).

## 4. Pelle — verdetto confermato

Secondo metodo ("guided Lab": ombreggiatura solo da L* con guadagno dal rapporto dei campioni, a\*b\* ruotati/scalati per tinta e croma dei campioni; nessuna statistica del render bersaglio), un passo adiacente (warm ↔ beige):
- m→f 6,28 di ΔE medio per banda (max 9,79), f→m 6,13 (max 9,68); non tingere: 8,55. Migliora, ma resta **2,7× la soglia**;
- toni lontani (da m warm): porcelain 19,2 % pixel saturati, fair 12,6 %; deep σL 12,6 → 4,4 e livelli L 56 → 20, ebony 56 → 16 (bande).

**Verdetto: un render per tono** (come §2 di AVATAR_ASSET_PRODUCTION_LIST).

## 5. Capi — graphite e navy candidati

Maglietta quasi nera delle master (opaco, sotto il collo, L* < 30), tinta calibrata sulla media misurata; "grana" = σ del passa-alto di L* rispetto all'originale.

| Colore | guadagno L | grana × (m / f) | bruciati % | Esito |
|---|---|---|---|---|
| graphite #26272B | 1,8 | 1,78 / 1,81 | 0 | candidato |
| navy #1C2130 | 1,5 | 1,47 / 1,50 | 0 | candidato |
| charcoal #36383C | 2,7 | 2,61 / 2,70 | 0,0 | render (granuloso) |
| olive #3B3F33 | 2,9–3,0 | 2,87 / 2,98 | 0,1–0,2 | render (granuloso) |
| stone #8E8981 | 6,5 | 5,95 / 6,06 | 2–5 | render |
| ivory #E8E2D6 | 10,2 | 6,2 / 5,9 | 43 | render |

Soglia: grana ≤ 2,0 (oltre, a 1:1 il tessuto appare sporco: `reports/colour/garments_{m,f}.webp`), bruciati ≤ 0,5 %. **Non realizzati**: la maschera usata è grezza (lascia il collo nero) e non esiste ancora un passo che derivi i capi sulle parti (tank, hoodie). Restano "serve un render" con nota "candidate" in `colour.ts`.

## 6. Interfaccia per il build (`derive`) — da collegare (V4-C / orchestratore)

```
python3 -I scripts/avatar/colour.py derive --out DIR [--genders m,f] [--kinds eye,hair,brow]
```
```python
colour.derive(out_dir, genders=("m", "f"), kinds=("eye", "hair", "brow"), root=REPO) -> list[DerivedLayer]
DerivedLayer = {gender, slot: "eyeColor"|"hairColor"|"browColor", id, value: "#RRGGBB", src: "<file in out_dir>",
                x, y, w, h,                   # px della tela busto 1024×1536 (tier full; per md scalare ×0,75)
                over: "base" | "hair:<key>",  # sopra cosa si compone (source-over)
                derivedFrom: "<file sorgente>", status: "derived", metrics: {...}}
```
- scrive solo i livelli che **passano**; `DIR/derived.json` = `{layers: [...]}`; deterministico; legge solo `masters.json`, le master e le parti.
- Per il manifest: copiare i file in `public/avatar/raster/<g>/` (o sottocartella), generare anche il tier `md`, e aggiungere i record; la forma TypeScript è `DerivedColourLayer` in `src/avatar-engine/colour.ts`.
- Ordine z: sopra `base`, sotto `eyesClosed`, capelli, accessori del viso. Se un preset di volto (`head`) sostituisce il viso della master, il livello occhi **non vale** per quel preset: va ri-derivato dal preset (stesso comando, sorgente diversa).
- `colour.ts` (motore/editor, TS puro): `colourAvailability(gender, slot, value)` → `{status: "rendered"|"derived"|"needs-render", layer?, note?}`; `derivedColourLayers(gender, slot?)`; `colourCoverage(gender, slot)`; `DERIVED_COLOUR_LAYERS`, `RENDERED_COLOURS`, `COLOUR_CANDIDATES`. Il test `tests/avatar-colour.test.ts` verifica che i record coincidano con `colour_study.json` e `derived.json`.
- `asset-schema.ts` `COLOUR_POLICY.eyeColor` dice ancora "[Hypothesis] not measured": va aggiornato da chi possiede quel file con le misure del §2.

## 7. Volto: tratti separabili? (§face)

`face_split_study.py`, tre esperimenti sulle master (regioni ellittiche dalle ancore; naso al 62 % tra linea occhi e bocca):

**A. Scambio tra render diversi** (tratto dell'altra master, allineato con similitudine su eyeL, eyeR, mouth): eccesso di cucitura (ΔE tra media dentro/fuori al bordo, 24 settori, meno lo stesso sull'originale) e di luce (anello 8–16 px).

| Tratto | alpha: cucitura / luce | Poisson (OpenCV seamlessClone): cucitura / luce |
|---|---|---|
| occhi f→m | 6,03 / 1,47 | 2,37 / **11,39** |
| occhi m→f | 6,87 / 4,95 | 0,09 / 0,84 |
| naso f→m | 3,83 / 1,97 | 0,43 / 1,05 |
| naso m→f | 10,15 / 7,95 | 2,33 / **5,89** |
| labbra f→m | 5,64 / 2,89 | 0,43 / 3,01 |
| labbra m→f | 7,63 / 5,24 | 0,98 / 0,84 |

Alpha: ellissi di colore diverso ben visibili. Poisson nasconde il bordo ma sposta la luce dentro il tratto (fino a 11 ΔE) e porta con sé trucco/forma dell'altra persona (occhi f con mascara sul volto m): `A_swap_*.webp`.

**B. Stesso render, forma diversa** (naso/labbra scalati ±8 %): Poisson ≤ 1,1 di cucitura media (max settore 2,4–8,9), luce ≤ 2,9; alpha 0,0–2,8. Plausibile **solo dentro lo stesso render** (stessa luce e pelle).

**C. Tolleranza di allineamento** (tratto proprio spostato di e px): la cucitura nel settore peggiore supera 2,3 già a **1 px** (occhi 2,45 m; naso 4,75 m / 2,82 f; labbra a 2 px); il solo "fantasma" nella banda di sfumatura resta ≤ 2,3 fino a **2 px**. Un livello-tratto richiederebbe ancore entro 1–2 px, mentre la pipeline riallinea entro ±10 px.

**Verdetto per V4-A** (`reports/face_split/verdict.json`): `independentFeatures: false`, `allowed: ["eyeColor", "browColor"]`. **Niente tratti indipendenti (occhi/naso/labbra): preset di volto coerenti** (volto intero per preset, stessa luce e tono di pelle). Separabili solo i ricolori in loco: colore occhi (pronto, §2) e colore sopracciglia (maschera pronta, nessun colore valido finché i capelli non lo sono). Variazioni di forma di naso/labbra sono possibili solo come modifica dello stesso render all'interno di un preset, non come livelli liberi.

## 8. Rischi e limiti

- Le metriche degli occhi sono su due master; un preset di volto nuovo richiede di rilanciare `derive()` e guardare il foglio di confronto (la rilevazione dell'iride presume occhi aperti, frontali, iride ≥ ~10 px).
- Il blu su m è meno saturo del campione (29 % dei pixel con croma ridotto per restare in gamut): plausibile, ma più "grigio-blu" del campione.
- Hair: la conclusione dipende da una sola coppia di render quasi identici; servono render reali per decidere.
- Capi: candidati misurati su una maschera grezza della t-shirt delle master, non sulle parti.
- La soglia JND 2,3 su ΔE76 è una convenzione; i fogli `.webp` restano il controllo finale.
