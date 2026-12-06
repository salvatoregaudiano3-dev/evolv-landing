# EVOLV Avatar Studio V4 — audit, architettura modulare, modello dell'editor

_Agente V4-A, dicembre 2026, base `c28e168`. Avatar fotorealistico illustrato 2.5D: mai cartoon, nessuna finta rotazione a 360°.
Documenti collegati: [`AVATAR_ASSET_PRODUCTION_LIST.md`](AVATAR_ASSET_PRODUCTION_LIST.md) (inventario delle immagini mancanti, prompt, nomi),
[`AVATAR_AI_ASSET_LIST.md`](AVATAR_AI_ASSET_LIST.md) (specifiche comuni, ancore, QA), [`AVATAR_ENGINE.md`](AVATAR_ENGINE.md)._

Codice di questo lavoro: `src/avatar-engine/catalog.ts` (`STUDIO_CATALOG`, `STUDIO_TARGET`, `studioAccepted`, `studioOptionIds`),
`src/avatar-engine/face-presets.ts`, `src/avatar-engine/editor-model.ts`, `src/avatar-engine/compat.ts` (`STUDIO_COMPAT`),
`src/avatar-engine/animation.ts` (respiro), test `tests/avatar-editor-model.test.ts`.

---

## 1. Audit (stato reale, misurato con `editorModel`)

### 1.1 Arte raster che esiste davvero

| Genere | Vista | Immagini |
|---|---|---|
| m | busto | master (`warm` #C99270, capelli `crop`, barba `stubble`, `tee`), parti `hair:slick`, `beard:short`, `top:hoodie`, `top:tank` (+ base ridotta) — tutte QA ok |
| f | busto | master (`beige` #D3A07C, `ponytail`, `tee`), parte `top:tank` **needs-fix** (`straightEdge 0,94 > 0,7`): non offerta |
| m, f | figura intera | **nessuna** (`rasterHasView(g, "full") = false`) |
| m, f | occhi chiusi | **nessuno** (`blinks: []`) |
| — | miniature | 10 |

La vista **Volto** è un'inquadratura della master busto (`rasterFrame("face")`): ha la stessa arte del busto, senza il top.

### 1.2 Slot × opzioni × genere × vista → disponibilità oggi

Legenda: **funziona** = scegliendola cambia davvero il piano raster (dimostrato con il diff dei piani, §3);
**fisso** = è l'unico aspetto illustrato (la master), non è una scelta; **derivabile** = ottenibile per tinta secondo
`asset-schema.ts` `COLOUR_POLICY`/`colourPlan`, **da confermare da V4-B** (finché V4-B non dichiara la trasformazione non è offerto);
**pianificato** = nessuna immagine. "Salvabile" = `sanitize` (AvatarConfigV1) accetta l'id oggi.

| Slot | Target V4 (per genere) | Dichiarati m / f | Salvabili oggi m / f | Funzionano busto m | Funzionano busto f | Fisso m / f | Derivabili m / f | Figura intera |
|---|---|---|---|---|---|---|---|---|
| Volto (preset) | 6 forme via 8 preset | 8 / 8 | 8 / 8 | 0 | 0 | p01 / p01 | 0 | 0 |
| Tono pelle | 10 | 10 / 10 | 10 / 10 (hex) | 0 | 0 | warm / beige | 0 (per-render) | 0 |
| Forma viso | 6 | 6 / 6 | 6 / 6 | 0 | 0 | — | — | 0 |
| Forma occhi | 6 | 6 / 6 | 5 / 5 | 0 | 0 | — | — | 0 |
| Colore occhi | 8 | 8 / 8 | 8 / 8 | 0 | 0 | brown / brown | 6 / 6 | 0 |
| Sopracciglia | 6 | 6 / 6 | 5 / 5 | 0 | 0 | — | — | 0 |
| Naso | 6 | 6 / 6 | 5 / 5 | 0 | 0 | — | — | 0 |
| Labbra | 6 | 6 / 6 | 5 / 5 | 0 | 0 | — | — | 0 |
| Capelli | 20 | 20 / 20 | 6 / 5 | **2** (crop, slick) | 0 | — / ponytail | — | 0 |
| Colore capelli | 12 | 12 / 12 | 12 / 12 | 0 | 0 | espresso / darkbrown | 1 / 1 | 0 |
| Barba (m) | 10 (+ none) | 11 / — | 6 / — | **2** (stubble, short) | — | — | — | 0 |
| Corporatura | 6 | 6 / 6 | 4 / 4 | 0 (non visibile nel busto) | 0 | — | — | 0 |
| Top | 15 | 15 / 15 | 4 / 4 | **3** (tee, hoodie, tank) | 0 | — / tee | — | 0 |
| Pantaloni | 10 | 10 / 10 | 3 / 3 | 0 (solo figura intera) | 0 | — | — | 0 |
| Scarpe | 8 | 8 / 8 | 3 / 3 | 0 (solo figura intera) | 0 | — | — | 0 |
| Accessori | 15 | 15 / 15 | 5 / 5 | 0 | 0 | — | — | 0 |

**Totale opzioni che funzionano oggi: uomo 7, donna 0** (su ~150 dichiarate per genere). Figura intera: 0 per entrambi.
Le opzioni "derivabili" degli occhi (6) poggiano su un'ipotesi non misurata (`COLOUR_POLICY.eyeColor` "[Hypothesis]");
quella dei capelli (1: `darkbrown` per m, `espresso` per f, entro ΔE 7) su una misura tra due render scuri.

### 1.3 Lacune dell'app (branch `integration/redesign-v2` f20edca, letto in sola lettura)

- `AvatarEditor.tsx` mostra le liste **legacy** del motore (15 toni, 6 forme viso, 5 occhi, 12 colori occhi, 5 sopracciglia/nasi/labbra,
  6/5 capelli, 15 colori capelli, 6 barbe, 4 corporature, 4 top, 3 pantaloni, 3 scarpe, 5 accessori: ~99 opzioni per genere).
  Le opzioni "planned" (build di sviluppo o `EXPO_PUBLIC_SHOW_PLANNED=1`) **restano selezionabili e vengono salvate** (commento di `OptionList`):
  è esattamente ciò che il committente ha visto sull'iPhone — si tocca e non cambia nulla.
- La disponibilità dell'adapter v04 conta come "illustrated" anche i valori di riferimento non disegnati da un'immagine propria
  (forma viso `oval`, occhi `almond`… = quelli che la master "rappresenta"): uomo ~15 "illustrated" di cui solo 7 sono scelte reali; donna ~10, di cui 0.
- `DEFAULTS.f.skin` = #DCAE8A (`light`) ma la master femminile è #D3A07C (`beige`): la configurazione femminile predefinita ha la pelle "non illustrata".
  Correzione consigliata (valore, non forma del JSON): `DEFAULTS.f.skin = "#D3A07C"` — `config.ts` non è di questo agente.
- `raster.ts` elenca l'accessorio busto come `studs`, il catalogo come `earrings`: gli orecchini risultano "non visibili nel busto". Da allineare a `earrings` (owner di `raster.ts`).
- Vista figura intera: correttamente non illustrata (manca la master `full`).

### 1.4 Respiro: misura e correzione

- **Motore** (`sampleIdle` + `rasterIdleMatrices`): scala **non uniforme** `scaleY ≤ 1,006` attorno al fondo della tela (y = 1536). Sul busto
  maschile: pupille spostate di 6,6 px, mento 5,0 px, sommità 8,0 px; distanza occhi–mento 261 → 262,6 px (+0,6 %), sommità–mento +3,0 px:
  **il volto si allunga** a ogni respiro (sul web `rasterRigMatrices` con ampiezza 0,7: +0,42 %).
- **App** (`AvatarStage.tsx`): `scale` **uniforme** 1 → 1,012 attorno al centro della vista: il volto non si deforma ma tutta la figura
  "pompa" dell'1,2 % (≈ 6 px su una testa di 500 px). Si legge come zoom, non come respiro. Il percorso `AvatarLayers` con `breathScale` è invece non uniforme come il motore.
- **Correzione nel motore (fatta)**: `IdlePose.breathLift` (px della tela, ≤ 0) — sollevamento **rigido** di testa e spalle di ≤ 3 px
  (`BREATH_LIFT_PX`, ≈ 1 pt su un telefono largo 390 pt che mostra il busto), nessuna scala: `rasterIdleMatrices` resta una pura traslazione
  (test). `breathScale` rimane nel tipo per compatibilità ma `sampleIdle` lo tiene a 1.
- **Consiglio per l'app** (repository di Fable): sostituire `scale 1 → 1,012` con `translateY 0 → −1 pt` (o usare `breathLift` del motore).
- **Pianificato**: respiro del solo torace (spalle che salgono, testa ferma) richiede livelli separati testa/torso → stesso prerequisito di `headSway`.
- **Battito di ciglia**: il clip `blinkOverlay` è pronto ma non parte (nessun overlay occhi chiusi): **arte mancante**, P0 dell'inventario.

---

## 2. Architettura

### 2.1 Catalogo V4 con id stabili per genere

`catalog.ts` `STUDIO_CATALOG` dichiara **tutte** le opzioni dei target (per genere: 10 toni, 6 forme viso, 6 occhi + 8 colori, 6 sopracciglia,
6 nasi, 6 labbra, 20 capelli, 12 colori capelli, 10 barbe (m), 6 corporature, 15 top, 10 pantaloni, 8 scarpe, 15 accessori). Regole degli id:
`[a-z0-9]+(-[a-z0-9]+)*` (colori `[a-z]+`), compatibili con i nomi di `import_batch.py` (`NAME`, `MASTER _{tone}`, suffisso `~{x}`).
Ogni id che una configurazione salvata può contenere oggi è dichiarato (test): nessun id orfano. I campi sono quelli di **AvatarConfigV1**,
invariato: valori stringa, colori scritti come hex (`patch` dell'opzione).

### 2.2 Modello del volto: preset coerenti (decisione)

Un **preset** = forma viso + occhi + sopracciglia + naso + labbra, illustrato come **un solo livello `head` per tono di pelle e vista**
(`face-presets.ts`, 8 preset per genere; p01 = il volto della master). Perché:
1. su un volto fotorealistico un livello naso/labbra/occhi indipendente deve combaciare con texture della pelle, ombre e anatomia intorno: ogni
   scarto si vede come un adesivo (già annotato in AVATAR_AI_ASSET_LIST §0);
2. il numero di immagini resta lineare (preset × toni) e ogni volto si revisiona per intero;
3. nessun campo nuovo: il preset si salva nei 5 campi esistenti (`presetOf`, `presetPatch`), tutti con id già accettati da `sanitize`.

Le singole caratteristiche restano un **aggancio tipizzato** (`FeatureVerdict`): quando V4-B dimostra che una caratteristica si sostituisce
senza artefatti, si passa `{ eyes: { independent: true, evidence } }` a `editorModel`; lo slot di quella caratteristica viene allora valutato
sul piano (oggi resta pianificato con `verdict:v4b-feature-<slot>` tra i requisiti). Fino ad allora gli slot per caratteristica sono
"regolazione fine" (`advanced`), mai offerti come funzionanti.

### 2.3 Promozione di un id dichiarato

Un id V4 non ancora accettato da `sanitize` (es. `hair:afro`) è **solo dichiarato**: non si può salvare, non viene mai offerto. Diventa
salvabile quando (a) la sua arte supera il QA e (b) l'id entra nella lista legacy di `catalog.ts`. Vincolo trovato: il test del renderer
vettoriale (`tests/avatar-engine.test.ts`, "ogni opzione cambia il disegno") rende ogni id legacy un obbligo per `compose.ts`; promuovere
un id richiede quindi un proxy vettoriale in `compose.ts` (owner del renderer vettoriale) o il ritiro di quel test per gli id solo raster.
L'editor lo indica con `engine:promote:<slot>:<id>` nei requisiti.

### 2.4 Colore (aggancio V4-B)

- Pelle: **un render per tono** (base per tono, misura `tint_study.json`). Nessuna tinta.
- Capelli: tinta solo nella famiglia scura (entro ΔE 7, L ≤ 25); copertura minima dei 12 colori = **10 render per acconciatura**
  (jet copre black, espresso copre darkbrown) — da riconfermare con V4-B.
- Occhi: ricolorazione dell'iride [ipotesi]: 2 render coprirebbero gli 8 colori, **0 immagini** se V4-B conferma la maschera dell'iride.
- `ColourHook` (`editor-model.ts`): V4-B fornisce la trasformazione che il renderer applica; solo un colore con trasformazione dichiarata
  diventa "funziona" (la trasformazione entra nella firma del piano).

### 2.5 Matrice di compatibilità (`compat.ts`)

- `COMPAT_RULES` (runtime): aggiunta `headphones-hide-earrings`.
- `STUDIO_COMPAT` (dichiarativa sugli id V4, non applicata finché gli id non sono promossi; test: nomina solo id dichiarati):
  capelli × cappuccio/cappelli (cappuccio nasconde `hairBack` dei capelli lunghi; cap/beanie/bucket-hat nascondono `hairFront`;
  capelli voluminosi escludono i cappelli), barba × preset (barbe registrate per famiglia di mascella, stubble per gruppo di tono),
  corporatura × capi (capi `full` per corporatura, cinghie per corporatura), top × pantaloni (top aderenti `~tucked` in leggings/biker,
  oxford in chinos/jeans, capi larghi mai infilati), scarpe × pantaloni (orli lunghi sopra stivali/high-top: solo ordine dei livelli),
  occlusione accessori (occhiali da sole vs occhiali, cuffie vs auricolari, collo chiuso nasconde la catenina, maniche lunghe nascondono l'orologio).

### 2.6 Viste

Volto, Busto, Figura intera con proporzioni coerenti: Volto = inquadratura della master busto; Figura intera disponibile **solo** se esiste
una master `full` con le ancore del corpo (`viewAvailability`). Nessuna rotazione finta: niente viste laterali senza arte dedicata.

---

## 3. API `editor-model.ts` (pura, senza framework)

```ts
editorModel(config: unknown, view: "face" | "bust" | "full", opts?: {
  engine?: RasterEngine;          // default: manifest generato
  reference?: AvatarConfig;       // default: DEFAULTS[gender]
  colour?: ColourHook;            // V4-B: trasformazioni colore dichiarate
  features?: FeatureVerdict;      // V4-B: caratteristiche del volto indipendenti
}): EditorModel
// EditorModel = { gender, view, viewAvailable, views: ViewAvailability[], faceModel, sections, counts }
// section → slots: { id, label, kind: preset|single|swatch|multi, inView, evaluatedIn, advanced?, selected,
//                    working: EditorOption[], fixed?: EditorOption, planned: EditorOption[] }
// EditorOption = { id, label, availability: illustrated|derivable|planned, effect: visual|none, selectable,
//                  selected, accepted, patch, swatch?, thumbnail?, requires: string[], reason? }
applyEditorOption(config, slotId, optionId): AvatarConfig   // risultato sempre sanitizzato
viewAvailability(gender, opts?): { view, available, requires }[]
editorOptions(model)                                          // lista piatta (test, analisi)
```

Regole:
- **`working`**: opzioni disegnate (nessun `missing` per quello slot, parte con QA ok o colore con trasformazione dichiarata), con piani
  **diversi a due a due** nello slot, e salvabili. Prova: si compone il piano raster (livelli, file, box, overlay occhi chiusi) + le
  trasformazioni colore per ogni opzione e si confrontano le firme; per gli accessori si confronta acceso vs spento (un accessorio coperto, es.
  catenina sotto la felpa, ha effetto `none`).
- **`fixed`**: lo slot ha un solo aspetto disegnato (la master): mostrato come fisso, non come scelta.
- **`planned`**: tutto il resto, separato e da mostrare compresso, con `requires` = id degli asset dell'inventario (stem dei file accettati da
  `import_batch.py`), più prerequisiti `engine:…` (lavoro motore), `verdict:…` (V4-B), `colour:…` (trasformazione colore).
- Uno slot non visibile nella vista richiesta (top nel Volto, pantaloni nel Busto) è valutato nella vista più vicina che lo mostra
  (`inView: false`, `evaluatedIn`), o elencato tutto pianificato se quella vista non ha master.
- Deterministico (test), nessun I/O, nessuna dipendenza da React/RN.

Test (`tests/avatar-editor-model.test.ts`): target e id del catalogo; preset distinti, salvabili, p01 = master; determinismo; nessuna
opzione `working` con piano identico a un'altra; ogni opzione pianificata elenca asset con nomi validi; stato di oggi (m 7 funzionanti, f 0,
figura intera non disponibile); una nuova parte con QA ok diventa funzionante, una needs-fix no; l'aggancio colore e il verdetto sulle
caratteristiche; respiro come traslazione pura; matrice di compatibilità.

---

## 4. Inventario

Vedi [`AVATAR_ASSET_PRODUCTION_LIST.md`](AVATAR_ASSET_PRODUCTION_LIST.md): P0 **34** immagini, P1 **193**, P2 a lotti (stima ~1.500, senza colori dei capi).

## 5. Richieste ad altri agenti / owner

| Per | Richiesta |
|---|---|
| V4-C (`import_batch.py`) | validare `{slot}:{value}` anche contro `studioOptionIds()` (id dichiarati) e mettere in staging, non rifiutare, gli id non ancora promossi; riconoscere gli slot `body` (corporature `full`), `eyes`/`brows`/`nose`/`lips` (solo se V4-B li approva) |
| V4-B | verdetto per caratteristica (`FeatureVerdict`) e `ColourHook` (capelli famiglia scura, iride); conferma dei 10 render capelli per acconciatura |
| Owner `raster.ts` | lookup del livello `head` per preset (`engine:preset-head-layer`: parte `face` con valore = id preset, `when` sui 5 campi) e base per tono (`masters.json` con chiave tono); `studs` → `earrings` |
| Owner `config.ts` | `DEFAULTS.f.skin` = tono della master (#D3A07C) |
| Owner `compose.ts` | proxy vettoriale per gli id promossi (§2.3) |
| App (Fable) | usare `editorModel` (mostrare solo `working` come scelte, `planned` compresso e non selezionabile); respiro come traslazione |

## 6. Rischi

- Coerenza del volto tra toni: ogni tono è una nuova generazione della master; la QA misura geometria (`faceDiff`), non l'identità percepita: revisione visiva obbligatoria.
- I preset per tono crescono come preset × toni × viste (8 × 10 × 2 × 2 = 320 livelli `head` a catalogo completo, più gli occhi chiusi corrispondenti).
- Figura intera: estrazione di pantaloni/scarpe e taratura dei capelli alla scala ~3× più piccola non ancora scritte (servono le prime immagini).
- Le soglie degli occhi chiusi sono tarate solo su fixture sintetiche.
