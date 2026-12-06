# EVOLV — Lista di produzione delle immagini avatar (da generare esternamente)

_Documento operativo. Regole generali, prompt di base, ancore misurate e storia dei test: [`AVATAR_AI_ASSET_LIST.md`](AVATAR_AI_ASSET_LIST.md) (§1 specifiche comuni, §2.0 ancore busto, §15 QA, §16–17 import, §19 figura intera, §20 occhi chiusi). Qui non si ripetono: si elenca **cosa generare, in che ordine e con quali soglie di accettazione**._

**Regola fissa: nessuna immagine segnaposto viene prodotta da noi.** Un'opzione senza immagine reale resta "non illustrata": il motore la riporta in `missing` e lo studio pubblico non la offre. Ogni voce sotto è quindi un **blocco documentato** finché il file non arriva e passa il QA.

---

## 1. Stato reale (dicembre 2026)

| Esiste davvero | Dettaglio |
|---|---|
| Master busto | `art/avatar/masters/m_bust_master.webp` (tono "warm" #C99270, capelli crop, stubble, t-shirt nera), `f_bust_master.webp` (tono "beige" #D3A07C, ponytail, t-shirt nera) |
| Parti busto | m `hair:slick`, m `beard:short`, m `top:hoodie`, m `top:tank` (+ base ridotta), f `top:tank` (**needs-fix**: `straightEdge 0.94 > 0.7`) |
| Miniature | 10 (aspetto delle master + parti) |
| Vista figura intera, occhi chiusi, volti, corporature, toni pelle aggiuntivi, colori capelli, pantaloni, scarpe, accessori | **nessuna immagine** |

## 2. Decisioni misurate che determinano la lista

Misure: `python3 -I scripts/avatar/tint_study.py` → `scripts/avatar/reports/tint_study.json` (le due master mostrano toni di pelle e di capelli **adiacenti** del catalogo: si ricolora una master verso l'altra e si confronta con il render vero, per fasce di luminanza, ΔE76; soglia di percezione ~2,3).

| Asse | Misura | Decisione (`asset-schema.ts` `COLOUR_POLICY`) |
|---|---|---|
| **Pelle** | Un solo passo (warm → beige): HSL 8,9 di errore medio (peggio che non ricolorare: 8,5), multiply 5,9 (max 7,5); solo il trasferimento Lab alimentato con le statistiche del render reale scende a 3,2. Toni lontani: porcelain 23–39 % di pixel saturati; deep/ebony con multiply dimezzano contrasto (σL 12,6 → 6,3) e livelli (56 → 28: bande); con HSL/Lab luci bruciate | **Un render per tono** (nessuna tinta a runtime) |
| **Capelli** | Tra i due scuri reali: HSL 1,35 medio / 2,2 max (sotto soglia). Verso copper/sand/platinum/silver ogni metodo fallisce (multiply 7–24 % saturati, Lab 9–17 %, HSL appiattisce: σL 9 → 6,7–7,5, lucentezza 2,5 → 1,2) | **Tinta solo nella famiglia scura** (ΔE ≤ 7 da un colore renderizzato, L* ≤ 25): 13 render coprono i 15 colori (jet→black e espresso→darkbrown per tinta) |
| **Capi** | Tutti i capi esistenti sono quasi neri | **Un render per colore**. [Ipotesi] un render grigio medio "da tingere" potrebbe funzionare: rifare `tint_study.py` sulla prima coppia reale prima di cambiare |
| **Corporatura** | — (vincolo geometrico) | Base **per corporatura × vista × tono**; i capi della vista `full` **per corporatura** (regola `garments-per-build`) |
| **Volto** | §0 di AVATAR_AI_ASSET_LIST | Preset completi (livello `head`) per tono di pelle |

Conseguenza sul catalogo completo (15 toni × 4 corporature × 2 viste × 2 generi = 240 basi, prima di volti, capelli × colori e capi per corporatura): migliaia di immagini. Per questo la produzione è a **priorità**: P0 sblocca le tre cose che oggi mancano del tutto, P1 completa l'offerta per la corporatura e i toni P0, P2 è il catalogo esteso.

## 3. Regole comuni a ogni immagine (riassunto, dettagli in AVATAR_AI_ASSET_LIST §1)

- **Tela**: busto 1024 × 1536; figura intera 1024 × 2048 (multipli di 4). Mai ritagliare, ridimensionare o spostare.
- **Allineamento**: ogni variante si genera **modificando la master del suo genere e della sua vista** (allegata), cambiando una sola cosa. Le ancore della master (§2.0 per il busto, §19 per la figura intera) devono restare entro **±10 px / ±1°** (la pipeline riallinea entro questi limiti; oltre, `scaleDev` > 0,10 o `faceDiff` > 22 la rifiutano).
- **Sfondo**: trasparente; se non disponibile, grigio uniforme #808080 senza ombre o pavimento.
- **Luce, camera, stile**: identici alle master approvate (`art/avatar/masters/*`): key calda dall'alto a sinistra, fill debole da destra, rim fredda dal retro destra; frontale, 85 mm, nessuna rotazione; "high-end semi-realistic digital painting"; nessun logo o testo.
- **Riferimenti da allegare**: sempre la master del genere e della vista; per un nuovo tono anche la master dell'altro genere come riferimento di stile; per le varianti della figura intera anche la master busto dello stesso genere (stesso volto).
- **Prompt**: prompt di base (§1) per le nuove master; prompt di modifica (§1) per le varianti, con `{ELEMENTO}` e `{DESCRIZIONE}` della tabella.
- **Negative prompt comune** (da aggiungere sempre):
  `cartoon, anime, 3d render, plastic skin, glossy skin, extra fingers, deformed hands, logo, text, watermark, head tilt, turned head, cropped head, cropped feet, different person, different face, changed hairline, changed lighting, background gradient, floor, cast shadow, jewelry (unless requested), hair over shoulders (unless requested), zoom, reframe`
- **Consegna**: PNG originali in `art/avatar/inbox/` con i nomi esatti sotto, poi `import_batch.py --dry-run`, `import_batch.py`, `build_parts.py --post`, `validate.py` (AVATAR_AI_ASSET_LIST §16–17).

## 4. Soglie di accettazione (quelle della pipeline)

| Controllo | Soglia | Dove |
|---|---|---|
| Volto invariato (`faceChange`) | ≤ 4 | `qa_thresholds.json` (tutte le parti) |
| Residuo di registrazione (`faceDiff`) | ≤ 22 | capelli, barba, occhi chiusi |
| Testa/collo invariati (`headChange`) | ≤ 4 | capi |
| Riscalatura (`scaleDev`) | ≤ 0,10 | capi |
| Secondo collo (`neckBump`) | ≤ 0,06 | capi |
| Spalle (`shoulderUp` / `shoulderDown`) | ≤ 0,35 / 0,10 (sopra la t-shirt); ≤ 0,15 / 0,15 (pelle scoperta) | capi |
| Cucitura dritta su pelle (`straightEdge`) | ≤ 0,7 | capi scollati |
| Occhi chiusi | `outsideChange` ≤ 0,5, `eyeChange` ≥ 2 | §20 [ipotesi, tarate su fixture sintetiche] |
| Dimensione file (`asset-schema.ts` `FILE_BUDGETS`, busto; × 1,33 in figura intera) | base 160 KB / md 100 KB; base ridotta 400 / 240; parte viso 220 / 130; capo 480 / 280; overlay 80 / 50; miniatura 24 KB | `validate.py` |
| Coerenza | ancore = `masters.json`, box nella tela e sulla griglia di 4 px, id noti al catalogo, regole `compat.ts` rispettate, hash aggiornati | `validate.py` |

Il QA misura la geometria, non lo stile: le miniature vanno comunque guardate.

## 5. P0 — sblocca figura intera, parità femminile, toni di pelle (13 immagini)

| # | File (inbox) | Slot / livello | Genere | Vista | Prompt specifico (dopo il prompt di base o di modifica) | Riferimenti |
|---|---|---|---|---|---|---|
| 1 | `m_full_master.png` | base `body` (athletic, warm) | m | full 1024 × 2048 | `Full body, standing, strict front view, the SAME man as the attached bust portrait (same face, hair crop, stubble, skin tone), black fitted crew-neck performance t-shirt, black tapered joggers with cuffs, white minimalist running shoes. Arms relaxed at the sides with a 15px gap from the torso, open relaxed hands next to the thighs, feet hip-width apart. Head top at 6% of image height, soles at 97%, nothing cut by the frame.` | `m_bust_master` |
| 2 | `f_full_master.png` | base `body` (athletic, beige) | f | full | idem con `the SAME woman ... (same face, sleek ponytail, skin tone), black fitted crew-neck performance t-shirt, black high-waist leggings, white minimalist running shoes` | `f_bust_master` |
| 3 | `f_bust_top_tank.png` (rifare) | `top` + base ridotta | f | bust | `{ELEMENTO}` = t-shirt → `a black athletic sports bra with wide straps; soft natural anatomy of neck, collarbones and shoulders, no hard straight lines across the skin` | `f_bust_master` |
| 4 | `f_bust_hair_bob.png` | `hairFront` | f | bust | `{ELEMENTO}` = hair → `a chin-length sleek dark brown bob, same hair colour as the master, hairline unchanged, no strands over the eyes` | `f_bust_master` |
| 5 | `f_bust_top_hoodie.png` | `top` | f | bust | `{ELEMENTO}` = t-shirt → `a black technical zip hoodie, zipped to the collarbone, hood down behind the neck, no logos` | `f_bust_master`, `m_bust_top_hoodie` (stile) |
| 6–9 | `m_bust_master_fair.png`, `_tan`, `_brown`, `_deep` | base `body` per tono | m | bust | `{ELEMENTO}` = skin tone → `{fair #E6BD9C / tan #A06E4C / brown #70452C / deep #4E2F1F} skin tone with natural undertones and subsurface warmth in the shadows; same person, same features, same hair, same t-shirt` | `m_bust_master`, `f_bust_master` |
| 10–13 | `f_bust_master_fair.png`, `_tan`, `_brown`, `_deep` | idem | f | bust | idem | `f_bust_master`, `m_bust_master` |

Note P0:
- #3 sostituisce una variante già importata: prima dell'import rimuovere a mano la riga `f` `top:tank` da `scripts/avatar/parts.json` (l'import rifiuta per conflitto, di proposito: sostituire un asset approvato è una decisione revisionata).
- I nuovi toni sono **basi**, non parti: la pipeline oggi registra una base per genere e vista; la base per tono richiede di estendere `masters.json` con la chiave del tono (lavoro motore pianificato all'arrivo delle immagini, senza immagini non si scrive). Alla consegna le ancore vanno rimisurate e devono coincidere con quelle della master entro ±4 px.
- Le master `full` portano le ancore del corpo di §19 (`views.py` rifiuta ancore mancanti o fuori ordine).
- Accettazione: `faceDiff` ≤ 22 rispetto alla master per i toni (stesso volto); per le master `full` revisione visiva + `validate.py` senza errori.

## 6. P1 — completare corporatura athletic e toni P0 (stima ~110 immagini)

| Gruppo | File (schema nomi) | Quantità | Note di compatibilità |
|---|---|---|---|
| Occhi chiusi | `{g}_bust_eyesclosed_base.png`, `{g}_full_eyesclosed_base.png` | 4 (+ 4 per tono P0 = 16) | §20; per frange sugli occhi un overlay con `when` |
| Capi busto mancanti | `m_bust_top_longsleeve`, `f_bust_top_longsleeve` | 2 | — |
| Capelli busto | m `buzz`, `curls`, `long`, `bun`; f `bun`, `curls`, `long`, `ponytail` = master | 7 | `long`: anche file `hair-back` (livello `hairBack`, dietro le spalle) → +2; regole `hood-over-long-hair`, `long-hair-hides-earrings` |
| Barbe | m `full`, `goatee`, `mustache`, `none` | 4 | `none` = rimuovere lo stubble della master |
| Capi figura intera (athletic, `build: athletic`) | `{g}_full_top_{hoodie,tank,longsleeve}` (+ `tee` per f se la master f non lo mostra), `{g}_full_bottom_{shorts,leggings|joggers}`, `{g}_full_shoes_{minimal,high}`, `{g}_full_acc_watch` | ~16 | `tank-requires-base` (base ridotta), `sleeves-hide-watch`, `garments-per-build` |
| Top infilato | `{g}_full_top_{tee,longsleeve}~tucked` | 4 | regola `top-tucked-in-leggings`; finché manca si usa la versione non infilata |
| Volti | `m_bust_face_{square,angular}`, `f_bust_face_{heart,round}` (§2.2) | 4 | livello `head`; per tono: × 4 toni P0 = +16 |
| Parti che mostrano pelle per tono | `{g}_bust_top_tank~{fair,tan,brown,deep}.png` (messi in staging dall'import fino alla base per tono) | 8 | la base ridotta contiene pelle: un render per tono |
| Capelli figura intera | stesse acconciature in vista `full` | ~14 | [Probabile] estrazione da ritarare sulla scala della figura intera (§19) |

## 7. P2 — catalogo esteso (stima: migliaia; si pianifica per lotti dopo P1)

| Gruppo | Formula | Ordine di grandezza |
|---|---|---|
| Toni di pelle rimanenti | 10 toni × 2 generi × 2 viste × 4 corporature | 160 basi |
| Corporature slim, muscular, solid | 3 × 2 generi × 2 viste × 5 toni P0 + tutti i capi `full` per corporatura | 60 basi + ~50 capi |
| Colori capelli | 13 render (policy) − 1 già fatto, per ogni acconciatura e genere | ~12 × 13 acconciature ≈ 150 |
| Colori capi | per-render: 6 colori × capi × corporature | da decidere dopo la verifica [ipotesi] del render grigio |
| Espressioni (`{g}_bust_expression_{smile,focused}.png`, messe in staging) | `smile`, `focused` × genere × tono | 4 per tono |
| Accessori | `glasses`, `headphones`, `earrings`, `chain` (busto), `watch` (full); pianificati `cap`, `backpack`, `towel` (non ancora nel catalogo) | ~12 |

## 8. Cosa resta bloccato finché le immagini non arrivano

- Figura intera illustrata (`rasterHasView(g, "full")` = false): bloccata da P0 #1–2.
- Parità femminile nello studio pubblico (oggi 1 sola alternativa reale per f, e in needs-fix): P0 #3–5.
- Qualsiasi tono di pelle diverso dalle master: P0 #6–13 (per misura, non si ricolora).
- Estrazione di pantaloni, scarpe, accessori di corpo, volti (`head`), capelli posteriori: i tipi sono dichiarati (`build_parts.py` `LAYER_OF`, `asset-schema.ts`), ma l'estrazione si scrive e si tara sulla prima variante reale.

## 9. Quantità P0 / P1 e costi stimati

| Priorità | Immagini | Costo pubblicato stimato (dai file attuali: parte 90–420 KB, md ~60 %, miniatura 5–15 KB) |
|---|---|---|
| P0 | 13 | ~4 MB (full + md + miniature) |
| P1 | ~110 | ~25–35 MB; manifest sopra 300 parti → suddiviso per genere automaticamente |
