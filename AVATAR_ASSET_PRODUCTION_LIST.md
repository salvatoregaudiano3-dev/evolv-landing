# EVOLV — Lista di produzione delle immagini avatar (V4, da generare esternamente)

_Documento operativo, riscritto per lo Studio V4 (dicembre 2026). Architettura e audit: [`AVATAR_STUDIO_V4.md`](AVATAR_STUDIO_V4.md).
Specifiche comuni, ancore misurate, storia dei test, QA e import: [`AVATAR_AI_ASSET_LIST.md`](AVATAR_AI_ASSET_LIST.md) (§1, §2.0, §15–17, §19, §20).
Gli id delle opzioni sono quelli di `src/avatar-engine/catalog.ts` `STUDIO_CATALOG`; i preset volto quelli di `src/avatar-engine/face-presets.ts`.
Ogni nome qui sotto è anche l'id che `editorModel` elenca in `requires` per l'opzione che sblocca._

**Regola fissa: nessuna immagine segnaposto viene prodotta da noi.** Un'opzione senza immagine reale resta pianificata: il motore la
riporta in `missing`, l'editor la mette in `planned` e non la offre come scelta.

---

## 1. Stato reale

| Esiste | Dettaglio |
|---|---|
| Master busto | `art/avatar/masters/m_bust_master.webp` (tono `warm` #C99270, `crop`, `stubble`, `tee` nera), `f_bust_master.webp` (tono `beige` #D3A07C, `ponytail`, `tee` nera) |
| Parti busto | m `hair:slick`, m `beard:short`, m `top:hoodie`, m `top:tank` (+ base ridotta), f `top:tank` (**needs-fix**, da rifare) |
| Miniature | 10 |
| Tutto il resto (figura intera, occhi chiusi, preset volto, toni, colori capelli, pantaloni, scarpe, accessori) | **nessuna immagine** |

| Colore occhi | 7 colori derivati per genere (`public/avatar/raster/{g}/eye_*.webp`, sezione `derived` del manifest) + marrone della master: **nessuna immagine da generare** |

Opzioni che funzionano oggi (busto, `editorModel`, verificate da `tests/avatar-editor-v4.mjs`, ogni opzione cambia lo stage): **uomo 15** (occhi 8, capelli 2, barba 2, top 3), **donna 8** (occhi 8). `f top:tank` resta `needs-fix` e non è offerto.

## 2. Come l'architettura riduce il numero di immagini

| Asse | Regola V4 | Effetto sul conteggio |
|---|---|---|
| Volto | **Preset** (forma + occhi + sopracciglia + naso + labbra) = 1 livello `head` per tono e vista; p01 è la master stessa | 8 preset invece di 6 × 6⁴ combinazioni; nessun livello per singola caratteristica finché V4-B non lo approva |
| Pelle | Un render **per tono** (misura `tint_study.json`): la base del tono è una nuova master del tono | 10 toni = 9 basi in più per genere e vista |
| Capelli, barbe, top coprenti, accessori | **Indipendenti dal tono** (aggiungono pixel sopra la base) | 1 file per opzione, genere e vista |
| Parti che scoprono pelle (`tank`, `beard:none`) | Per tono (contengono pelle) | × toni solo per queste |
| Colore capelli | Tinta nella famiglia scura (V4-B da confermare): **10 render** coprono i 12 colori (jet ⊃ black, espresso ⊃ darkbrown) | 9 render in più per acconciatura invece di 11 |
| Colore occhi | Ricolorazione dell'iride, **confermata e pubblicata** (V4-B/V4-C) | 0 immagini |
| Corporatura | Conta **solo nella figura intera**: basi e capi `full` per corporatura; il busto resta unico | i capi del busto non si moltiplicano |
| Occhi chiusi | Un overlay per (preset, tono, vista), solo dove esiste quel volto | segue i preset prodotti, mai a catalogo pieno anticipato |

## 3. Regole comuni a ogni immagine

- **Tela**: busto **1024 × 1536**; figura intera **1024 × 2048** (multipli di 4). Mai ritagliare, ridimensionare o spostare.
- **Allineamento**: ogni variante si genera **modificando la master del suo genere e della sua vista** (allegata), cambiando una sola cosa.
  Ancore busto (px, `scripts/avatar/masters.json`): uomo pupille (434, 439)/(608, 437), bocca (522, 588), mento (522, 700), collo (525, 930);
  donna come in AVATAR_AI_ASSET_LIST §2.0. Tolleranza **±10 px / ±1°** (la pipeline registra e misura). Figura intera: ancore del corpo di §19.
- **Camera**: frontale stretta, obiettivo ~85 mm equivalente, testa dritta (l'uomo ha il mento appena alzato nella master: mantenerlo), nessuna rotazione.
- **Luce**: identica alle master: key calda dall'alto a sinistra, fill debole da destra, rim fredda da dietro a destra.
- **Stile**: "high-end photorealistic illustrated digital painting", pelle con texture naturale, mai cartoon/anime/3D.
- **Scala e taglio**: busto tagliato a metà petto come la master; figura intera dalla sommità ai piedi interi, piedi sul bordo `ground`.
- **Sfondo**: trasparente; se non disponibile, grigio uniforme #808080 senza ombre né pavimento.
- **Riferimenti da allegare**: sempre la master del genere e della vista (`art/avatar/masters/m_bust_master.webp` o `f_bust_master.webp`);
  per un nuovo tono anche la master dell'altro genere come riferimento di stile; per la figura intera anche la master busto dello stesso genere.

**Prompt di modifica (inglese, per tutte le varianti)**:
`Edit the attached image. Change ONLY the {ELEMENT}: {DESCRIPTION}. Keep exactly the same person, face, identity, skin tone, lighting,
camera, framing, pose, scale and canvas size. Photorealistic illustrated digital painting matching the attached master. Transparent background.`

**Negative prompt comune (sempre)**:
`cartoon, anime, comic, 3d render, plastic skin, glossy skin, airbrushed, extra fingers, deformed hands, logo, text, watermark, head tilt,
turned head, three-quarter view, cropped head, cropped feet, different person, different face, changed hairline, changed lighting,
changed camera, zoomed, background gradient, floor, shadow on background, any difference from the attached master outside the {ELEMENT}`

**Nomi** (devono passare `import_batch.py`): parti `{g}_{view}_{slot}_{id}[~{x}].png|webp` (regex `NAME`), master `{g}_{view}_master[_{tone}]`
(regex `MASTER`), occhi chiusi `{g}_{view}_eyesclosed_{tag}` + sidecar JSON con `when`. Gli slot `face`, `hairback`, `bottom`, `shoes`, `acc`,
le master per tono e i suffissi `~{x}` vengono **messi in staging** (validati, conservati, in attesa del passo motore); `hair`/`beard`/`top`
con id dichiarati dal catalogo dello studio ma non ancora salvabili vengono **messi in staging** (`declared-{slot}`), non rifiutati;
solo un id sconosciuto al catalogo viene rifiutato. Tutti i 188 nomi di questa lista sono riconosciuti (`test_align_masking.py`).

**Consegna**: originali in `art/avatar/inbox/`, poi `import_batch.py --dry-run`, `import_batch.py`, `build_parts.py --post`, `validate.py`.

## 4. Soglie di accettazione

| Controllo | Soglia | Dove |
|---|---|---|
| Volto invariato (`faceChange`) | ≤ 4 | tutte le parti (non i preset `head`) |
| Residuo di registrazione (`faceDiff`) | ≤ 22 | capelli, barba, occhi chiusi, master per tono |
| Testa/collo invariati (`headChange`) | ≤ 4 | capi |
| Riscalatura (`scaleDev`) | ≤ 0,10 | capi |
| Secondo collo (`neckBump`) | ≤ 0,06 | capi |
| Spalle (`shoulderUp`/`shoulderDown`) | ≤ 0,35 / 0,10 (sopra la t-shirt); ≤ 0,15 / 0,15 (pelle scoperta) | capi |
| Cucitura dritta su pelle (`straightEdge`) | ≤ 0,7 | capi scollati |
| Occhi chiusi | `outsideChange` ≤ 0,5, `eyeChange` ≥ 2 [ipotesi, fixture sintetiche] | overlay |
| Preset `head` | mento e collo ±4 px rispetto alla master; sommità, orecchie e attaccatura invariate; revisione visiva dell'identità | [da tarare sul primo preset] |
| File (`FILE_BUDGETS`, busto; × 1,33 figura intera) | base 160 / md 100 KB; base ridotta 400 / 240; parte viso 220 / 130; capo 480 / 280; overlay 80 / 50; miniatura 24 KB | `validate.py` |
| Coerenza | ancore = `masters.json`, box su griglia 4 px, id noti, regole `compat.ts`, hash | `validate.py` |

Il QA misura la geometria, non lo stile né l'identità: ogni lotto si guarda.

## 5. P0 — blink, figura intera, parità femminile, preset principali, toni (34 immagini)

Toni P0 per genere: tono della master + `fair` (#E6BD9C), `tan` (#A06E4C), `deep` (#4E2F1F).

| # | File | Livello | Tela | {ELEMENT} → {DESCRIPTION} / prompt | Sblocca |
|---|---|---|---|---|---|
| 1–2 | `m_full_master.png`, `f_full_master.png` | base `full` | 1024 × 2048 | prompt nuovo: `Full body, standing, strict front view, the SAME man/woman as the attached bust portrait (same face, same hair, same skin tone), black fitted crew-neck performance t-shirt, black tapered joggers (m) / black high-waist leggings (f), white minimalist running shoes, arms relaxed slightly away from the body, feet hip-width apart, whole body visible with margin above the head and below the feet` | vista Figura intera |
| 3–4 | `m_bust_eyesclosed_base.png` + `.json` `{"when": {"face":"oval","eyes":"almond","brows":"straight","nose":"straight","lips":"balanced","skin":"#C99270"}}`; `f_bust_eyesclosed_base.png` (when: preset p01 f + `"skin":"#D3A07C"`) | `eyesClosed` | 1024 × 1536 | eyes → `both eyes gently closed, relaxed eyelids, lashes visible; nothing else changes` | battito di ciglia |
| 5–10 | `{g}_bust_eyesclosed_p01-{fair,tan,deep}.png` + `when` (p01 + skin del tono) | `eyesClosed` | busto | idem, sulla master del tono (#11–16) | blink sui toni P0 |
| 11–16 | `m_bust_master_{fair,tan,deep}.png`, `f_bust_master_{fair,tan,deep}.png` | base per tono (staging `master-tone`) | busto | skin tone → `{fair #E6BD9C / tan #A06E4C / deep #4E2F1F} skin tone with natural undertones and subsurface warmth in the shadows; same face, same stubble (m), same hair` | 3 toni per genere |
| 17 | `f_bust_top_tank.png` (rifare: prima rimuovere la riga f `top:tank` da `parts.json`) | `top` + base ridotta | busto | t-shirt → `a black athletic sports bra with wide straps; soft natural anatomy of neck, collarbones and shoulders, no hard straight lines across the skin` | parità f |
| 18 | `f_bust_top_hoodie.png` | `top` | busto | t-shirt → `a black technical zip hoodie, zipped to the collarbone, hood down behind the neck, no logos` (stile: `m_bust_top_hoodie`) | parità f |
| 19 | `f_bust_hair_bob.png` | `hairFront` | busto | hair → `a chin-length sleek dark brown bob, same colour as the master, hairline unchanged, no strands over the eyes` | parità f |
| 20 | `f_bust_hair_long.png` (+ estrazione `hairBack` dalla stessa immagine) | `hairFront` + `hairBack` | busto | hair → `long straight dark brown hair falling behind the shoulders, centre parting, same colour as the master, ears partly covered` | parità f |
| 21–23 | `m_bust_face_{p02,p03,p04}~warm.png` (staging `head`) | `head` | busto | face → p02 `an angular face, high cheekbones, hooded eyes, straight brows, slightly aquiline nose, thinner lips`; p03 `a square face with a strong wide jaw, almond eyes, bold straight brows, wide nose, balanced lips`; p04 `a round soft face, round eyes, soft arched brows, button nose, full lips`. Aggiungere: `keep the same hair, ears position, neck, t-shirt and skin tone` | 3 preset m |
| 24–26 | `f_bust_face_{p02,p03,p04}~beige.png` | `head` | busto | p02 `an oval face, round eyes, high arched brows, button nose, cupid's bow lips`; p03 `an angular face, upturned eyes, fine brows, straight nose, thinner lips`; p04 `a round soft face, almond eyes, soft arched brows, wider nose, full lips` | 3 preset f |
| 27–32 | `{g}_bust_eyesclosed_{p02,p03,p04}-{tone master}.png` + `when` (preset + skin) | `eyesClosed` | busto | eyes closed, sulla variante del preset | blink sui preset |
| 33–34 | `m_full_eyesclosed_base.png`, `f_full_eyesclosed_base.png` + `when` p01 | `eyesClosed` | figura intera | idem su `{g}_full_master` | blink in figura intera |

Lavoro motore legato a P0 (non immagini): base per tono in `masters.json` (#11–16), lookup `head` per preset (`engine:preset-head-layer`),
estrazione `head` e `hairBack` tarate sulla prima immagine. Prima consegnare #1–4, #17–20, poi il resto.

## 6. P1 — busto completo sui toni principali (193 immagini)

| Gruppo | Nomi | Quantità |
|---|---|---|
| Toni rimanenti (busto) | `{g}_bust_master_{porcelain,light,olive,bronze,mocha}` + il tono non-master tra `warm`/`beige` | 6 × 2 = **12** |
| Occhi chiusi dei toni rimanenti | `{g}_bust_eyesclosed_p01-{tone}` + `when` | **12** |
| Preset P0 sui toni P0 non-master | `{g}_bust_face_{p02,p03,p04}~{fair,tan,deep}` | 3 × 3 × 2 = **18** |
| Preset P1 (p05, p06) sui 4 toni P0 | `{g}_bust_face_{p05,p06}~{tone}` | 2 × 4 × 2 = **16** |
| Occhi chiusi di quei preset | `{g}_bust_eyesclosed_{preset}-{tone}` + `when` | **34** |
| Tank per tono P0 (pelle scoperta) | `{g}_bust_top_tank~{fair,tan,deep}` | **6** |
| Rasatura (m, toglie lo stubble della master) per tono P0 | `m_bust_beard_none~{warm,fair,tan,deep}` | **4** |
| Capelli busto | m: `curls, long, bun, afro, locs, waves, cornrows, twists, buzz, fade, quiff, side-part, undercut, fringe, taper, pompadour, shoulder, shaved` (18); f: `curls, bun, afro, locs, waves, cornrows, twists, buzz, pixie, lob, braid, box-braids, high-ponytail, low-bun, half-up, shag, bangs` (17). I lunghi (`long, shoulder, locs, box-braids, braid, half-up, ponytail, high-ponytail, twists`) danno anche `hairBack` dalla stessa immagine | **35** |
| Barbe (m) | `m_bust_beard_{heavy-stubble,mustache,goatee,circle,van-dyke,corporate,full,long}` | **8** |
| Top busto | per genere: `longsleeve, oversized-tee, compression, crewneck, quarter-zip, henley, polo, oxford, track-jacket, bomber, windbreaker, gilet` (+ `hoodie` m già fatto) | 12 × 2 = **24** |
| Accessori visibili nel busto | `{g}_bust_acc_{glasses,sunglasses,earrings,headphones,cap,beanie,headband,earbuds,bucket-hat,chain,towel,backpack}` | 12 × 2 = **24** |
| **Totale P1** | | **193** |

Prompt P1 (stesso prompt di modifica; {ELEMENT}/{DESCRIPTION}): capelli `hair → {style}, same hair colour as the master, hairline consistent`
(ricci/afro/locs/twists/cornrows: `natural texture, no wig look`); barbe `facial hair → {style}, same colour as the hair, natural density`;
top `t-shirt → a black {garment}, no logos, natural fabric folds, same neckline position`; accessori `add {accessory} (black/neutral, no logos)`;
preset come in P0 con la descrizione del preset (`face-presets.ts`). Compatibilità da rispettare (`compat.ts` `STUDIO_COMPAT`): cappelli
senza capelli voluminosi sotto (cap/beanie/bucket-hat coprono la frangia), cuffie sopra le orecchie (coprono gli orecchini), collo chiuso
copre la catenina.

## 7. P2 — catalogo completo, figura intera per corporatura (a lotti, ~1.500)

| Gruppo | Formula | Immagini |
|---|---|---|
| Preset p02–p06 sui 6 toni restanti + p07–p08 su tutti i toni | 5 × 6 × 2 + 2 × 10 × 2 | 100 |
| Occhi chiusi corrispondenti | 1 per (preset, tono) | 100 |
| Tank e rasatura sui toni restanti | 6 × 2 + 6 | 18 |
| Barbe per famiglia di mascella (regola `beard-per-jaw`) | 7 barbe × 2 famiglie (squadrata, angolosa/lunga) | 14 |
| Colori capelli (se V4-B conferma la tinta scura) | 9 render × 20 acconciature × 2 generi, `{g}_bust_hair_{style}~{colour}` | 360 |
| Corporature figura intera | `{g}_full_body_{build}` 5 × 2 (tono master) + toni `{g}_full_master_{tone}` 9 × 2 + corporature × toni 5 × 9 × 2 | 118 |
| Capi figura intera per corporatura | top 15 × 6 × 2 + pantaloni 10 × 6 × 2 (`{g}_full_{slot}_{id}~{build}`) | 300 |
| Top infilati (`~tucked`, regole `fitted-top-tucked-v4`, `oxford-tucked-in-chinos`) | 7 top × 6 corporature × 2 | 84 |
| Scarpe | 8 × 2 (indipendenti dalla corporatura) | 16 |
| Accessori figura intera | 15 × 2 + zaino/asciugamano per corporatura 2 × 5 × 2 | 50 |
| Capelli e barbe in figura intera | 20 × 2 + 10 | 50 |
| Preset `head` e occhi chiusi in figura intera | [ipotesi: forse derivabili dal busto ridotto ~3×; da verificare sulla prima master `full`] 7 × 10 × 2 + 160 | fino a 300 |
| **Totale P2** | | **~1.500** |

Colori dei capi esclusi: per-render finché [ipotesi] un render grigio "da tingere" non viene misurato con `tint_study.py`.
Gli slot `body` (corporature) e le singole caratteristiche del volto richiedono che `import_batch.py` li riconosca (richiesta a V4-C).

## 8. Totali

| Priorità | Immagini | Sblocca |
|---|---|---|
| P0 | **34** | blink (busto e figura intera), figura intera, parità femminile (3 top, 3 capelli), 4 preset per genere (con p01), 4 toni per genere |
| P1 | **193** | busto completo: 10 toni, 6 preset sui toni principali, 20 capelli, 10 barbe, 15 top, 12 accessori |
| P2 | **~1.500** | catalogo completo, figura intera per corporatura, colori capelli |

Costo pubblicato stimato (dai file attuali: parte 90–420 KB, md ~60 %, miniatura 5–15 KB): P0 ~10 MB, P1 ~45 MB (manifest suddiviso per
genere automaticamente sopra 300 parti).
