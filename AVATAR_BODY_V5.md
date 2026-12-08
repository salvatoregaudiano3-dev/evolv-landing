# EVOLV — Corpo e motore V5 (validazione, non produzione)

_Branch `claude/evolv-avatar-25d-v03` · motore e kit su `claude/evolv-avatar-engine-bust1536` · 8 dicembre 2026 ·
nessun merge su main, evolv-app non modificato, produzione massiva non avviata._

## Sintesi: le corporature ora si distinguono e mani e braccia sono a posto, ma solo 4 immagini su 32 passano il QA

| | Pass | Review | Fail |
|---|---|---|---|
| Figure intere uomo (8) | 0 | 5 | 3 |
| Figure intere donna (8) | 0 | 2 | 6 |
| Busti 1536 uomo (8) | 0 | 0 | 8 |
| Busti 1536 donna (8) | 4 | 4 | 0 |
| **Totale (32)** | **4** | **11** | **17** |

Conteggio dai file `scripts/avatar/reports/body_v5/qa/*.json` (finitura SKIN_VERSION 15). Le soglie V3 e V5 sono
quelle fissate prima delle immagini (`qa_v5.py`): **non sono state abbassate**. [Certo]

Cosa è risolto rispetto a V4 [Certo, verificato sulle immagini]:
- **Mani e braccia:** 16/16 figure intere hanno braccia staccate dal corpo e mani visibili. In V4 le mani erano nascoste in
  8/8 figure femminili (correzione del report V4, che diceva 6/8).
- **Niente strisce chiare sui fianchi:** spariscono con la posa (guida openpose dallo scheletro MPFB2).
- **Stesso abbigliamento nero in tutte le 16 figure:** luminanza della maglia normalizzata.
- **Volto identico:** nucleo d'identità invariato al bit (`coreMaxDiff` 0 su 32/32).
- **Sfondo trasparente:** frangia grigia e scatola del collo rimosse in finitura.
- **Busti 1536:** ora seguono la larghezza della corporatura. Prima erano tutti larghi ~1030 px.

## 1. Corporature (fase 1)
- 8 corporature per genere. Taratura MPFB2: **12/14 misure entro ±3 %** (`mpfb/builds_fit_report_v5.json`).
- Fuori tolleranza:
  - donna molto piena: spalle −11 %, vita −9 % (i modificatori MPFB2 non arrivano oltre [Probabile]);
  - collo molto pieno: +15 % uomo, +17,5 % donna.
- `src/avatar-engine/catalog.ts` BUILDS = media × rapporti validati.
  - Corretto oggi un mio errore del commit d34e869: i valori di "full" erano finiti sulla forma labbra "full".
  - Test del motore: 122/122.
- Prima/dopo delle 16 sagome: `reports/body_v5/before_after_v4_v5.jpg`. Tavola delle guide: `builds_v5.jpg`.
- **Differenza tra corporature adiacenti** (1 − IoU sulla miniatura, `build_difference.json`):
  - 13/14 coppie sopra la soglia (6 %);
  - **uomo slim↔medium al 5,0 % (review)**: nelle guide V5 è meno distinta che in V4 (10,2 %). Anche altre coppie sono
    scese, pur con rapporti misurati più separati: donna medium↔athletic da 13 % a 9 %, curvy↔full da 16,5 % a 10 %;
  - causa [Probabile]: con le spalle più larghe le braccia si sovrappongono alla sagoma del busto.

## 2. Immagini (fase 3), cosa è stato fatto in questa ripresa
- **Asset già generati:** recuperati, nessuna immagine valida rigenerata.
- **16 busti rigenerati.** Due motivi:
  - il primo lotto aveva busti tutti della stessa larghezza;
  - poi, braccia incrociate in basso. Prompt corretto con "arms relaxed at the sides" e negativo "crossed arms".
- **3 busti rigenerati con un altro seme:** uomo atletico e muscoloso, donna muscolosa.
- **Ritocco locale dei polsi** (inpainting solo avambraccio-mano) sulle 8 figure in cui il rilevatore vedeva un orologio
  o una fascia. Le originali sono conservate come `_preretouch.png`.
- **Finitura, correzioni per difetti visti sulle immagini:**
  - frangia grigia sui bordi: pixel del colore dello sfondo di generazione rimossi lungo il bordo e nella fessura
    braccio–busto;
  - linea sottile sotto la mandibola dei busti: il modello ricalcava il contorno del collo dell'init; rimossi i tratti
    più sottili di 8 px fuori dal master;
  - bordo orizzontale sul collo dei busti: la correzione del colore del collo partiva con un taglio netto a mento+10;
    ora sale in 50 righe, e la parte del master sopra il taglio sfuma verso i pixel generati;
  - una mia regressione su `seamDE` delle figure intere femminili, introdotta e corretta nello stesso giro (la rampa
    vale solo per i busti).

## 3. Difetti residui (onesti)
Figure intere:

| Immagine | Esito | Difetto | Visto sull'immagine |
|---|---|---|---|
| uomo molto snello | fail | `seamLine` 9,2; collo ΔE 5,3 | **Non abbastanza snello**: braccia e gambe muscolose, poco diverso da "snello". Il prompt non basta contro lo stile del master [Probabile] |
| uomo atletico, muscoloso | fail / review | `blotchPct` 4,4 / 3,8 | Piccola etichetta bianca sull'orlo della maglia |
| uomo molto pieno | fail | collo ΔE 8,0 | **Tatuaggio sul braccio destro**; collo più scuro del viso |
| donna molto snella, snella, atletica | fail | `blotchPct` 7,3 / 5,6 / 6,2 | Pelle a chiazze sulle gambe; nell'atletica la mano destra è più chiara dell'avambraccio |
| donna formosa, piena, muscolosa | fail | `accessory` 0,14–0,20 | **Nessun orologio visibile** [Certo, ritagli dei polsi]: il rilevatore conta i pantaloncini neri accanto alla mano. Falso positivo, ma lo stato resta "fail" |
| donna muscolosa | fail | `handsVisible` 0,22 | Mano visibile ma spostata rispetto alla guida; logo bianco sui pantaloncini |
| donna molto piena | review | — | Maglia e pantaloncini fusi in una tunica; pancia "da gravidanza" già presente nella guida MPFB2 |
| donna media | review | — | Sottile striscia grigia al fianco |

Busti:

| Immagine | Esito | Difetto |
|---|---|---|
| uomo atletico, uomo muscoloso, donna muscolosa | fail / fail / review | **Avambracci incrociati o una mano in fondo all'inquadratura**, anche con il seme nuovo [Certo]. Con questo prompt il modello lo fa sistematicamente sulle corporature muscolose [Probabile] |
| busti maschili (tutti) | fail | `blotchPct` 6–15 e `skinDE` 7–9. Il master maschile misura **16,7 da solo** con la stessa metrica: la pelle abbronzata con ombre forti sul collo viene letta come "chiazze" [Certo per il numero, Probabile per la causa]. Sulle immagini il collo è più scuro del viso ma senza bordi. La soglia non è stata cambiata |
| busti molto pieni | — | Il collo resta stretto rispetto alle spalle: la testa del master, collo incluso, è fissa |

## 4. Consegne
- Tavole: `scripts/avatar/reports/body_v5/{m,f}_full.jpg` (8 figure intere per genere) e `{m,f}_wbust.jpg` (8 busti per
  genere).
- QA per immagine: `reports/body_v5/qa/`; parametri di generazione e ritocchi: `reports/body_v5/params.json`.
- **Anteprima interattiva del selettore** (privata, apribile da iPhone): https://claude.ai/artifact/F5Nm3MkeDEJk8MDpZS19q8
  - generata da `scripts/avatar/build_selector_preview.py`;
  - provata su una viewport iPhone 13 con 0 errori JS.
- **Test di memoria:** `AVATAR_ENGINE_BUST1536.md` sul ramo del motore.
  - Look maschile tipico a 1536 con ritaglio: 10,9 MB decodificati, contro i 14,0 senza ritaglio [Certo].
  - Budget di un look: 16 MB.
- **Kit per evolv-app:** `integration/evolv-app/` sul ramo del motore, che ora include i BUILDS V5 (commit 358b4a5,
  96f5cd2). Verifiche:
  - test del motore 138/138;
  - sulla copia di prova di evolv-app f20edca: typecheck ok, test del motore 151 passati / 7 saltati, mobile 61/61;
  - `app-patch.diff` è invariato (10 file): i BUILDS arrivano con l'import del motore `--ref 358b4a5`.
  - Rendering su dispositivo: **non verificato** (nessun simulatore qui).

## 5. Cosa propongo prima della produzione
1. **Busti:** tagliare il prompt all'altezza del petto ("chest-up portrait") e mascherare la fascia inferiore della tela
   come sfondo, così il modello non ha spazio per avambracci e mani. Costo: 3 busti, ~15 min.
2. **Uomo molto snello e tatuaggi:**
   - semi diversi per uomo molto snello e uomo molto pieno;
   - "tattoo" nel negativo.

   Il prompt dell'uomo molto snello va rafforzato **senza toccare le soglie**.
3. **Rilevatore accessori:** escludere i pantaloncini reali (pixel scuri connessi al capo), non solo la maschera della
   guida. È una correzione della misura, non della soglia: va validata su immagini con orologio vero (V4) prima di usarla.
4. **`blotchPct` sui busti maschili:** decidere se la metrica va normalizzata sul valore del master. Va fatto con una
   regola scritta prima di guardare i risultati, non per far passare queste immagini.
