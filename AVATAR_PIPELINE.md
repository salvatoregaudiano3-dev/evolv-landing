# EVOLV — Pipeline degli asset avatar (Studio V4)

Come una consegna di immagini generate esternamente (ChatGPT) diventa livelli pubblicati, senza smistamento a mano.
Elenco delle immagini da produrre: `AVATAR_ASSET_PRODUCTION_LIST.md`. Colore: `AVATAR_COLOUR.md`. Architettura: `AVATAR_STUDIO_V4.md`.

## Comando unico

```
python3 -I scripts/avatar/import_batch.py --from ~/Downloads/consegna.zip --dry-run   # piano: cosa entra, cosa resta in attesa, cosa è rifiutato
python3 -I scripts/avatar/import_batch.py --from ~/Downloads/consegna.zip             # importa
```

L'input può essere una cartella o uno `.zip` con i nomi di file della lista di produzione. Senza `--from`, legge `art/avatar/inbox/`. La sorgente non viene mai modificata.

## Cosa succede a ogni file

1. **Nome:** il nome viene normalizzato e riconosciuto: genere, vista, slot, id. Gli id vengono confrontati con il catalogo dello studio.
   - Un id **salvabile** viene importato.
   - Un id **dichiarato dal catalogo ma non ancora salvabile** viene messo in attesa (`declared-{slot}`).
   - Un id **sconosciuto** viene rifiutato con il motivo.
2. **Decodifica e tela:** il file deve essere PNG o WebP. Le parti devono avere alfa. Una tela della stessa proporzione ma di altra misura viene riscalata con un avviso.
3. **Allineamento (`align.py`, attivo di default):** registrazione per similitudine (scala, rotazione, traslazione) sulla zona stabile della master, più un controllo dell'esposizione (guadagno e offset).
   - Sotto 0,25 px la registrazione resta identità.
   - Le soglie di rifiuto sono 80 px, 15 % e 5°. Sono larghe perché le 5 consegne reali approvate derivano del 5–11 % in scala.
   - [Certo] Su perturbazioni sintetiche delle immagini reali (±12 px, ±3 %, ±2°, colore) l'errore è ≤ 0,18 px agli angoli e ≤ 0,012 % in scala.
4. **Maschera (`masking.py`):** maschera per differenza con la master, a soglia adattiva, limitata a una regione attesa per ogni tipo di livello e poi rifinita (contorno morbido, buchi, ciocche).
5. **Estrazione, ritaglio, tier e miniature (`build_parts.py`):** il livello viene ritagliato al box (multipli di 4) e salvato in WebP lossless. Vengono prodotti anche il tier `md` (×0,75) e la miniatura.
6. **QA geometrico (`qa.py`):** volto e testa invariati, scala, collo, spalle, braccia, bordi rettilinei, cambio fuori regione. Il verdetto è `ok` o `needs-fix`, e un `needs-fix` non viene mai mostrato come opzione funzionante.
7. **Manifest v3:** il manifest viene rigenerato con `assetVersion` e un hash per ogni file, e viene aggiornato il changelog. Il report è in `scripts/avatar/reports/last_import.json` e `QA_REPORT.md`.
8. **Rollback:** se la build fallisce, `parts.json` e i nuovi file vengono ripristinati e le uscite ricostruite.
9. **Rieseguibilità:** rieseguire con la stessa consegna non cambia nulla.

## Stato per tipo di livello

| Tipo | Estrazione | Validato su |
|---|---|---|
| capelli, barba, top, top-reveal | sì | immagini reali |
| occhi chiusi (blink) | sì | sintetico (nessun blink reale ancora) |
| `head` (preset del volto) | sì, per maschera | sintetico; una mascella più stretta della master lascia pelle scoperta (segnalata) |
| accessori testa / corpo / fronte | sì, per maschera | sintetico (occhiali: richiamo ≈ 0,99, precisione ≈ 0,88) |
| pantaloni, scarpe | sì, per maschera | sintetico; **richiedono la master full** con ancore del corpo |
| capelli dietro le spalle, top infilato, zaino, espressioni | in attesa | serve il primo campione reale per tarare |
| master per tono, per vista, per corporatura | in attesa | passo del motore scritto all'arrivo della prima immagine |

Un file in attesa viene copiato lossless in `art/avatar/staging/<tipo>/` e indicizzato in `art/avatar/staging/STAGED.json`, con il motivo del blocco.

## Colori derivati

`build_parts.py --derived` (attivo di default) esegue `colour.derive()` e pubblica i livelli del colore degli occhi: 7 colori per genere, più il marrone già presente nelle master. Escono come `public/avatar/raster/{g}/eye_{id}.webp` più il tier md, nella sezione `derived` del manifest, e il motore li trova con `rasterDerived()`.
- [Certo] La modifica resta confinata all'iride: ΔE fuori maschera = 0 e riflessi intatti.
- Capelli, pelle e capi **non** si derivano: servono render (vedi `AVATAR_COLOUR.md`).

## Verifiche

```
python3 -I scripts/avatar/build_parts.py --post      # deve lasciare `git status` pulito su public/avatar/raster e sul manifest
python3 -I scripts/avatar/validate.py                # CI: file, box, tier, compatibilità, budget
python3 -I -m pytest -q scripts/avatar/tests         # ~9 min
```

## Limiti noti
- Le maschere dei tipi nuovi sono tarate solo su modifiche sintetiche. La prima consegna reale di ciascun tipo va rivista a vista.
- L'allineamento raddoppia circa il tempo d'importazione (≈ 10 s per file).
- Gli orecchini nel raster si chiamano `studs`, mentre il catalogo usa `earrings`. Nessuna immagine esiste ancora, quindi l'allineamento dei nomi va fatto con la prima consegna.

## V5 — testa e corpo indipendenti (lotto sperimentale)

Contratto: `AVATAR_V5_CONTRACT.md`. Piano e test: `AVATAR_INCLUSIVE_PLAN.md` §2, §6, §8. Codice: `scripts/avatar/v5.py` (nomi, divisione testa/corpo, affine, ancore, estrazione), `warp.py` (thin-plate spline), `v5_lab.py` (test T1–T6), soglie in `scripts/avatar/v5_thresholds.json`.

### Comandi

```
python3 -I scripts/avatar/import_batch.py --from ~/Downloads/lotto_v5.zip --dry-run   # piano: ogni file del lotto letto come tipo v5-*
python3 -I scripts/avatar/import_batch.py --from ~/Downloads/lotto_v5.zip             # importa, esegue v5.process, poi build_parts --post
python3 -I scripts/avatar/v5.py process                                               # ricalcola teste, corpi e parti V5 dalle sorgenti
python3 -I scripts/avatar/v5_lab.py                                                   # T1–T6 → reports/v5/verdicts.json, LAB_REPORT.md, fogli .webp
python3 -I scripts/avatar/v5_lab.py --promote && python3 -I scripts/avatar/build_parts.py --post   # stati dai verdetti
```

### Tela e sfondo

- **E1:** la vista `full` accetta 1:2 (riscalatura uniforme a 1024 di larghezza, nessuna se è già 1024) e 2:3 (uniforme a 1024 × 1536, poi 256 righe trasparenti sopra e sotto). Mai deformazioni. Il report dice "padded from W×H". Il busto resta com'era; le altre proporzioni sono rifiutate con il motivo.
- **Sfondo piatto:** se un'immagine non ha trasparenza (o ne ha meno del 5 %) ma il bordo è un colore uniforme (il ripiego dei prompt: grigio #808080), lo sfondo connesso al bordo viene scontornato (riempimento dal bordo con tolleranza, bordo morbido 1–2 px, colore del bordo separato). Il report dice "keyed flat background #RRGGBB". Rifiuto se il bordo non è uniforme, se il soggetto tocca il bordo con quasi lo stesso colore o se il colore dello sfondo "cola" nel soggetto.

### Nomi del lotto (oltre a quelli V4, che restano validi)

| Nome | Cosa diventa |
|---|---|
| `{g}_bust_face_{pNN}~{tone}` | testa `pNN~tone`; `p01` al tono master (m `warm`, f `beige`) è il **riferimento V5**, salvato come nuovo file `art/avatar/masters/{g}_bust_head_p01.webp` registrato sulla tela della master (le master originali non si toccano) |
| `{g}_{bust\|full}_base_{build}[~{tone}]` | corpo (chiave `build` o `build~tone`); corporature: `v5.V5_BUILDS` (very-slim slim medium athletic muscular stocky/curvy full very-full) |
| `{g}_full_outfit-default_{build}` | tre parti per la corporatura: top `tee`, bottom `joggers` (m) / `leggings` (f), shoes `trainers` (differenza con la base della stessa corporatura, regioni busto/braccia, fianchi/gambe, piedi) |
| `{g}_{bust\|full}_{top\|bottom}_{id}~{build}` | parte con `build` (differenza con la base di quella corporatura) |
| `{g}_bust_hair_{id}` | capelli estratti rispetto al riferimento V5 (se esiste, anche nello stesso lotto; altrimenti percorso V4); un id dichiarato ma non salvabile (es. m `shoulder`) resta solo laboratorio |
| `{g}_bust_hair_{id}~{colour}` | solo laboratorio (`art/avatar/lab/{g}/`), mai pubblicato |

Le sorgenti V5 si salvano senza perdite in `art/avatar/v5/{g}/`; i livelli a tela intera in `art/avatar/layers/{g}/v5/`; i file pubblicati in `public/avatar/raster/{g}/v5/` (più il tier `md`). Senza dati V5, `build_parts.py --post` produce gli stessi byte di prima.

### Teste, corpi, ancore

- **Testa:** alfa della sola testa sopra una curva della mandibola (orecchio sinistro → mento → orecchio destro, abbassata di 0,06·io; il lobo resta alla testa), sfumata su 6 px, ritagliata sulla griglia di 4 px, tier full e md.
- **Corpo:** la base senza la propria testa (alfa 0 sopra la stessa curva portata dall'affine, collo conservato, sfumata).
- **Affine `head`:** busto = registrazione per similitudine della faccia della base sulla testa di riferimento; figura intera = scala iniziale dalla larghezza della testa nell'alfa, poi raffinamento con lo stimatore di `align.py` su un ritaglio attorno al volto. Nel manifest è la matrice SVG/CSS in coordinate continue.
- **Ancore del corpo** dalla silhouette (collo, spalle; per la figura intera anche vita, polsi, ginocchia, caviglie, suolo). Correzione a mano: `anchorsManual` nel record del corpo in `masters.json` (vince sulle automatiche, che restano in `anchorsAuto`).
- Se non esiste una master `full`, la vista `full` viene registrata dalla base `medium` (flag `"v5": true` in `masters.json`): la composizione V4 di quella vista mostra la base così com'è.

### Test di laboratorio (cosa serve)

| Test | File richiesti (per genere) | Criterio (dettagli in `v5_thresholds.json`) |
|---|---|---|
| T1 tono testa | `face_p01~{master}`, `face_p01~{fair,deep}`, `face_p02~{master}`, `face_p02~{fair,deep}` | ΔE medio per fascia ≤ 2,3, max ≤ 4,0, fuori gamut ≤ 0,5 %, σL 0,85–1,15 |
| T2 tono corpo | `face_p01~{master}`, `face_p01~deep`, `full_base_medium`, `full_base_medium~deep` | come T1 sulla pelle del corpo |
| T3 capi tra corporature | `face_p01~{master}`, `full_base_` e `full_outfit-default_` di very-slim/slim/medium e medium/full/very-full | IoU ≥ 0,97 (revisione 0,94), grana ≤ 2, deformazione ≤ 8 %, intimo scoperto ≤ 0,2 %, fuori silhouette ≤ 1 % |
| T4 testa innestata | `face_p01~{master}`, `bust_base_{very-slim,medium,very-full}`, `full_base_{very-slim,medium,full,very-full}` (+ capelli m `shoulder` / f `long`) | residuo ≤ 1,0 px (full) / 1,5 px (busto), scala ±3 %, rapporto testa/figura ±4 %, cucitura ΔE ≤ 3 (max 6), continuità ≤ 0,06, perdita ≤ 0,5 % |
| T5 colore capelli (f) | `face_p01~beige`, `hair_long`, `hair_long~{platinum,jet}`, `hair_bob`, `hair_bob~{platinum,jet}` | ΔE ≤ 2,3 (revisione ≤ 4), bruciati ≤ 0,5 %, gamut ≤ 5 % |
| T6 corporatura graduale | `face_p01~{master}`, `full_base_` very-slim/slim/medium e medium/full/very-full | IoU silhouette ≥ 0,95, deformazione ≤ 8 % fuori da testa/mani/piedi, regioni bloccate rigide ≤ 1 px |

Un file mancante dà `missing-input` con i nomi esatti da consegnare, mai un "pass". I fogli `.webp` in `scripts/avatar/reports/v5/` servono alla revisione a vista.

### Stati e promozione

- Tutto ciò che arriva dal lotto è `experimental` (teste, corpi); le parti V5 escono con QA `needs-fix` e il motivo "experimental (V5)", così l'editor non le offre come funzionanti.
- `v5_lab.py --promote` scrive in `verdicts.json` → `promoted` le teste, i corpi e le parti V5 di un genere solo se T4 è `pass` per busto e figura intera **su un lotto reale**. Un lotto sintetico (file `art/avatar/v5/SYNTHETIC`, creato dai test) non promuove mai nulla. `build_parts.py` legge `promoted` per mettere `ok`.
- T1, T2, T3, T5 e T6 decidono quante immagini produrre (toni derivati, colori, capi, regolazione graduale), non lo stato dei render consegnati.

### Validazione

- [Certo, sintetico] I test `scripts/avatar/tests/test_v5_*.py` lo provano su trasformazioni note delle master: padding E1 esatto, scontorno (IoU ≥ 0,99), i 53 nomi del lotto, innesto ritrovato entro 0,5 px, LUT, TPS, cucitura, `missing-input`, identità dei byte senza dati V5 (la corsa completa di `build_parts.py --post`, ~2,5 min, solo con `V5_SLOW=1`). Ogni corpo V5 dichiara `depicts: {"top": "tank"}` (la base indossa già la canotta / il top sportivo); `validate.py` controlla che gli id esistano nel catalogo.
- [ipotesi] Nessuna immagine V5 reale esiste ancora: soglie, maschere dei capi, curva della mandibola e ancore automatiche vanno verificate sul primo lotto.
