# EVOLV — Pilota V2: produzione automatica su GPU gratuita (notebook) e guida MPFB2

_7 dicembre 2026. Notebook: `kaggle/evolv_avatar_pilot.ipynb`, generato da `scripts/avatar/build_kaggle_notebook.py`. Codice: `scripts/avatar/pilot.py`, `localgen.py`, `warp.py`, `mpfb/render_guides.py`._

Etichette di affidabilità:
- **[Certo]** misurato o letto alla fonte;
- **[Probabile]** inferenza forte;
- **[ipotesi]** non provato.

## 0. Prima di tutto: due problemi di licenza

1. **Kaggle gratuito e uso commerciale [Probabile].**
   - Due ricerche indipendenti riportano la stessa clausola dei termini di Kaggle: uso consentito *"only for your own internal, personal, non-commercial use, and not on behalf of or for the benefit of any third party"*.
   - Da qui non è stato possibile aprire kaggle.com, quindi il testo va letto sul sito prima di avviare.
   - Il rischio non riguarda le immagini, che non sono vincolate da una licenza, ma l'uso del servizio: la conseguenza è la chiusura dell'account.
   - **La decisione spetta a te.** Il notebook è identico su Kaggle, Google Colab, Mac o una GPU propria; i termini di Colab gratuito non sono stati verificati.
2. **BiRefNet: zona grigia [Certo sui fatti, ipotesi sul rischio].**
   - Codice e pesi sono MIT.
   - I pesi però sono addestrati anche su DIS5K, i cui termini vietano l'uso commerciale del dataset. Se il divieto arrivi fino ai pesi addestrati non è chiarito: rischio basso-moderato.
   - Alternativa senza rischio: l'alfa dei pixel non modificati viene già dalla master. Solo la nuova sagoma richiede BiRefNet; in futuro potrà venire dalla maschera MPFB2.

## 1. Cosa produce il pilota (8 asset × 3 varianti)

| Asset | Passate | Note |
|---|---|---|
| `m_bust_face_p01~warm.png` | capelli (0,55) + barba (0,6) | testa di riferimento a capelli corti e senza barba |
| `f_bust_face_p01~beige.png` | capelli (0,55) | capelli tirati indietro |
| `{g}_bust_base_medium.png` | deformazione + forma (0,7) + capo (0,99) | canotta / reggiseno sportivo, spalle e braccia nude |
| `{g}_bust_base_very-slim.png` | come sopra | profilo 0,85–0,92 |
| `{g}_bust_base_very-full.png` | come sopra | profilo 1,18–1,42 (massiccio; per la morbidezza vedi §6) |

- Le corporature intermedie (slim, athletic, stocky, full) non sono nel pilota, e non c'è la figura intera: manca una master a figura intera da modificare.
- **Regola di ferro:** occhi, sopracciglia e naso non sono mai dentro una maschera. Il controllo d'identità verifica che restino **identici bit per bit**.

## 2. Controlli automatici (per ogni variante)

| Area | Misura | Soglia |
|---|---|---|
| Identità | differenza massima nella zona occhi-sopracciglia-naso rispetto alla master | 0 (misurato: 0 su 16/16): altrimenti `fail` |
| | quota del viso cambiata | testa ≤ 30 % (capelli), ≤ 60 % con rimozione della barba; base ≤ 10 % (fascia della mandibola ridipinta per evitare la cucitura) |
| Carnagione | ΔE della pelle nuova rispetto alla pelle del viso e del collo, dopo la correzione automatica Lab | ≤ 4 `pass`, ≤ 6 `review`, oltre `fail` |
| Geometria | larghezza del torace rispetto al profilo × la master | ≤ 6 % `pass`, ≤ 10 % `review` |
| | centratura del corpo; corpo fino al bordo inferiore | ≤ 3 %; ≥ 50 % |
| | ordine delle corporature (esile < media < robusta) | avviso nella selezione |
| Trasparenza | pixel semitrasparenti dentro il corpo | ≤ 0,5 % |
| | angoli trasparenti | sì |
| | alfa della testa rispetto alla master | IoU ≥ 0,98 |

- **Selezione automatica:** la variante `pass` con il punteggio più alto; altrimenti una `review`; mai una `fail`.
- **Selezione manuale:** con `OVERRIDE` (cella 1) si sceglie a mano.
- **Fogli di confronto:** `sheets/<asset>.jpg`, con esito e punteggio su ogni variante.

## 3. Riproducibilità e checkpoint

- **Pesi:** SDXL Inpainting è fissato al commit `115134f3…`, BiRefNet-lite al file ONNX con nome esatto.
- **Versioni:** le librerie sono fissate a quelle provate, tranne torch, che resta quello di Kaggle.
- **Seme:** `BASE_SEED + 1000·asset + 10·variante + passata`. Il generatore di numeri casuali gira su CPU, quindi il rumore iniziale è lo stesso su ogni macchina. Il calcolo in fp16 su GPU diverse può comunque dare differenze minime [Probabile].
- **Tracciabilità:** ogni variante salva in `state.json` semi, passate, profilo, modello, revisione e lo SHA-256 della master. Lo ZIP contiene `pilot_manifest.json` con tutto questo e i controlli.
- **Checkpoint:** dopo ogni variante, con scrittura atomica. Una sessione interrotta riprende saltando ciò che è fatto. Su Kaggle si aggiunge come input l'output della versione precedente (cella 3).
- Su Kaggle l'output di una versione si salva a fine esecuzione [ipotesi]. Il pilota dura meno di un'ora, quindi il rischio è basso; per la produzione conviene dividerla in lotti con `ONLY`.

## 4. Collaudo eseguito qui

Il notebook è stato eseguito intero, con `nbclient`, su CPU a 4 core e 15 GB di RAM, in modalità ridotta (`EVOLV_SMOKE`: **3 passi**, 2 varianti), su tutti gli 8 asset: 16 varianti in tutto.

**Esiti [Certo]:**

| Verifica | Esito |
|---|---|
| Generazione delle 16 varianti | 1711 s (≈ 95–130 s per variante su CPU) |
| Identità: zona occhi-sopracciglia-naso | **differenza 0** su 16/16 varianti, identica bit per bit alla master |
| Quota del viso cambiata | basi 1,5–5,8 %; testa femminile 24 %; testa maschile 50 % (rimozione della barba, soglia dedicata del 60 %) |
| Carnagione (ΔE dopo la correzione) | basi 0,7–3,9 `pass`; testa femminile 4,1–4,3 `review` |
| Trasparenza | angoli superiori trasparenti; semitrasparenze interne ≤ 0,06 %; IoU dell'alfa della testa ≥ 0,997 |
| Selezione automatica | 7 asset `pass`, 1 `review` (testa femminile, per il ΔE) |
| ZIP → `import_batch.py --dry-run` | **8/8 riconosciuti e importabili** come `v5-head` / `v5-body`, verdetto `experimental` |
| Ripresa dopo l'interruzione | provata davvero: il kernel è morto per memoria esaurita all'inizio della rifinitura; la riesecuzione ha saltato tutta la generazione (1 s) e ha completato il resto in 152 s |

**Errori trovati e corretti durante il collaudo:**
- **Alfa delle master tra 252 e 254, non 255.** Il viso usciva velato di grigio. Ora si ricalcola il colore su ogni pixel non pienamente opaco.
- **Maschera dei capelli maschili sulla coda del sopracciglio.** Ora ogni maschera esclude la zona d'identità più un margine di 32 px.
- **Andata e ritorno sul grigio con perdita fino a 2 livelli.** Ora ogni pixel mai mascherato viene ricopiato bit per bit dalla sorgente, la master o la master deformata.
- **Checkpoint obsoleti dopo un cambio di codice.** Ora la chiave include l'impronta dei parametri e la versione della pipeline.
- **Prompt troncati a 77 token da CLIP.** Ora sono compatti, al massimo 76 token.
- **Memoria esaurita con SDXL e BiRefNet insieme.** Ora le fasi sono separate e la memoria viene liberata; su 15 GB di RAM il kernel può comunque morire, e si riprende rieseguendo.

**Limiti che i controlli automatici NON coprono [Certo]:**
- A 3 passi i capi non cambiano davvero: la t-shirt resta t-shirt. È un collaudo della catena, non della qualità.
- Una variante con il collo macchiato di giallo (`m_bust_base_very-full`, v1) ha superato i controlli ed è stata **scelta automaticamente**. I controlli misurano identità, colore medio e alfa, non gli artefatti locali.
- **I fogli vanno guardati a vista prima di importare.** I fogli del collaudo sono in `scripts/avatar/reports/localgen/pilot_smoke/`.
- Nella vista busto la larghezza del torace satura il bordo della tela (≈ 1005–1024 px per media e robusta). Il controllo di larghezza e l'ordine delle corporature distinguono bene l'esile, **non la media dalla robusta**: lo segnala l'avviso nella selezione.

**Non è stato eseguito su Kaggle:** da questa sessione kaggle.com non è raggiungibile. Sono quindi [ipotesi]:
- che le versioni fissate si installino sul Python di Kaggle;
- i tempi su T4;
- che 30 GB di RAM evitino la morte del kernel.

Se l'installazione fallisce, l'errore appare nella cella 2. Se il kernel muore, si ripete **Save & Run All** con l'output precedente come input (§5, punto 10).

## 5. Da iPhone, passo per passo

1. **Scarica il notebook.** Apri `evolv_avatar_pilot.ipynb`, allegato in chat (circa 2,4 MB, contiene già le due master). Condividi → **Salva su File**.
2. **Accedi a Kaggle.** Apri **kaggle.com** in Safari e accedi. Se non l'hai mai fatto: profilo → Settings → **Phone verification**. Senza verifica non si attivano né la GPU né Internet.
3. **Passa al sito desktop.** In Safari tocca **aA → Richiedi sito web desktop**: la versione mobile nasconde alcuni menu.
4. **Importa il notebook.** **Create → New Notebook**, poi **File → Import Notebook → Browse files** e scegli il file da File.
5. **Imposta la sessione.** Nel pannello a destra (Settings / Session options):
   - **Accelerator: GPU T4 x2**;
   - **Internet: On**.
6. **Avvia senza restare connesso.** **Save Version → Save & Run All (Commit) → Save**. Puoi chiudere Safari: l'esecuzione continua sui server, circa 45–70 minuti [ipotesi].
7. **Guarda i risultati.** Profilo → Code → il notebook → la versione completata → scheda **Output** → `evolv_pilot/sheets/`: un foglio per asset, con ★ sulla scelta automatica.
8. **Scarica lo ZIP.** Nella stessa scheda Output scarica `evolv_v5_pilot_<data>.zip` e mandamelo in chat: lo importo io con `import_batch.py` ed eseguo `v5_lab.py`.
9. **Cambiare una scelta.** Apri **Edit** e imposta `OVERRIDE = {"m_bust_base_very-full.png": 2}` nella cella 1. Poi **Add Input → Your Work → Notebook Output** della versione precedente (così non rigenera) e di nuovo **Save & Run All**.
10. **Dopo un'interruzione.** Stessa procedura del punto 9, senza modificare la cella 1.

## 6. MPFB2 come guida geometrica (valutazione con prova reale)

**Cosa è stato fatto:** Blender 5.0.1 (wheel `bpy`, Python 3.11) senza schermo, su CPU, con MPFB2 dal repository ufficiale e i soli asset CC0. Sono stati creati 10 corpi: per ciascun genere molto esile, medio, muscoloso, robusto e plus-size morbido. Per ognuno sono state rese le mappe di profondità, delle normali e la sagoma, per busto e figura intera. Foglio: `scripts/avatar/reports/localgen/mpfb2_guide_sheet.jpg`. Script: `scripts/avatar/mpfb/render_guides.py`.

**Risultati [Certo]:**
- **Tempo:** circa 8 s per corpo, per entrambe le viste.
- **Plus-size morbido:** credibile, con pancia, fianchi, braccia e collo pieni. È proprio ciò che la sola deformazione 2D non otteneva.
- **Muscoloso:** corretto.
- **Robusto:** troppo vicino al medio; i cursori vanno ritarati.

**Limiti emersi [Certo]:**
- Il collo e le spalle di MPFB non coincidono con la master maschile: a y = 800 MPFB misura 456–537 px, la master 345 px. La master femminile coincide meglio.
- Serve un passaggio di allineamento: deformare le mappe guida, non la foto, con il `warp.py` esistente.
- L'integrazione con una ControlNet SDXL **non è ancora provata** (prossimo passo).

**Licenze [Certo, dalle fonti]:**

| Componente | Licenza | Uso commerciale |
|---|---|---|
| MPFB2 | codice GPL-3 | basta non ridistribuirlo; non lo ridistribuiamo |
| Asset MakeHuman | CC0 | sì: il team non rivendica alcun diritto su rendering ed esportazioni |
| Blender | GPL; Cycles Apache-2.0 | i rendering sono liberi [Probabile] |
| ControlNet `xinsir/controlnet-union-sdxl-1.0` (profondità + normali) | Apache-2.0 | sì |
| ControlNet `diffusers/controlnet-depth-sdxl-1.0` | OpenRAIL++ | sì, con le restrizioni d'uso |

**Raccomandazione:** inserire la guida MPFB2 nel pilota V3, solo per le corporature estreme e morbide. Per esile e media basta la deformazione, già nel pilota.

## 7. Licenze di tutta la catena

**Consentite per l'uso commerciale:**
- torch (BSD-3);
- diffusers, transformers, accelerate, safetensors, huggingface_hub (Apache-2.0);
- numpy, Pillow, scikit-image, onnxruntime, nbclient (permissive);
- rembg (MIT), ma **solo** con il modello indicato esplicitamente;
- SDXL Inpainting (OpenRAIL++). Le restrizioni d'uso dell'allegato A vanno riportate nei termini dell'app. Il punto 10 vieta i consigli medici: niente valutazioni corporee "sanitarie" basate sugli avatar.

**Da evitare:**
- BRIA RMBG, il modello predefinito di rembg;
- FLUX.1 dev;
- i pesi InsightFace (InstantID, PuLID, FaceID);
- SMPL-X;
- i modelli di prova virtuale degli abiti;
- Depth Anything Base/Large (CC-BY-NC).
