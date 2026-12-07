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
