# EVOLV — Avatar V6: quality gate (validazione, non produzione)

_Branch `claude/evolv-avatar-25d-v03` · motore e kit su `claude/evolv-avatar-engine-bust1536` (5e83b76 → 50eeabf) ·
12 dicembre 2026 · nessun merge su main, evolv-app non modificato, produzione massiva non avviata, nessun servizio a pagamento._

## Sintesi: l'obiettivo 32/32 non è raggiunto. Basi utilizzabili: 14/32 (tutte busti). Nessuna figura intera approvata.

| | QA pass | QA review | QA fail | Revisione visiva: approvate | da rivedere |
|---|---|---|---|---|---|
| Figure intere uomo (8) | 6 | 2 | 0 | 0 | 8 |
| Figure intere donna (8) | 3 | 5 | 0 | 0 | 8 |
| Busti uomo (8) | 4 | 4 | 0 | 8 | 0 |
| Busti donna (8) | 6 | 2 | 0 | 6 | 2 |
| **Totale (32)** | **19** | **13** | **0** | **14** | **18** |

- QA da `scripts/avatar/reports/body_v6/qa/*.json` (finitura SKIN_VERSION 24). Soglie V3/V5/V6 **invariate** rispetto a F1.
  [Certo]
- Revisione visiva individuale in `reports/body_v6/visual_review_v6.json`, con una nota per immagine.
  - Usabile = QA non fail **e** revisione visiva "approved".
  - Le review del QA sui busti (seamDE 5,4–7,2) non corrispondono a difetti visibili: busti approvati a vista.
  - Quattro figure femminili erano state approvate su fondo scuro; ricontrollate su fondo chiaro, sono state
    declassate.
- Da V5 (sotto le regole V6) a ora:
  - QA da 5 / 12 / 15 (pass / review / fail) a 19 / 13 / 0 [Certo];
  - V5 non aveva revisione visiva formale.

## Difetti residui (non nascosti)

| Difetto | Immagini | Tentativi fatti | Stato |
|---|---|---|---|
| Macchie scure "pelose" sulle ginocchia | 8/8 figure intere uomo | `level_legs`, schiarimento delle sole deviazioni scure, Telea (peggiore) | Aperto: serve un inpainting SDXL locale delle ginocchia [Probabile] |
| Sagoma del collo con angoli netti / riquadro di tono sotto il mento, visibile su fondo chiaro | 8/8 figure intere donna (più marcato su curvy, full, very-full) | `match_below_cut`, `heal_seam_row`, `neck_from_gen` (migliora il tono, non la sagoma) | Aperto |
| Linea chiara orizzontale sotto la mascella su fondo chiaro | figure intere uomo | `heal_seam_row` | Aperto |
| Maglia e pantaloncini fusi in una tutina | f very-full | — | Aperto: richiede rigenerazione |
| Banda chiara sulle cosce sotto l'orlo, piccolo logo sui pantaloncini | f muscular | `level_legs`, `gen_marks` (0 segni trovati) | Aperto |
| Macchia arancione sul braccio in basso a sinistra | busti f full, f very-full | — | Aperto |
| Avambraccio con texture trapiantata (ex tatuaggio) che sembra pelo | m very-full | 3 tentativi (F2) | Tatuaggio rimosso, texture imperfetta |

**Causa tecnica comune, figure intere** [Probabile]:
- il volto master è incollato sopra il corpo generato con un taglio rettilineo poco sotto il mento;
- il collo generato è più largo della mascella del master, da cui angoli e gradini;
- le correzioni di colore deterministiche non correggono la sagoma.

**Soluzione alternativa proposta, non eseguita:** rigenerare la fascia mascella–collo con un inpainting SDXL guidato
da una maschera che segue il contorno della mascella del master, invece del taglio rettilineo. Su questa macchina:
- ogni rigenerazione a figura intera richiede ~75–83 min;
- l'ultima è stata terminata per memoria esaurita;
- 16 figure ≈ 20+ ore.

Serve una GPU, gratuita (notebook del pilota V2) o della macchina dell'utente.

## F2 — correzioni fatte

| Richiesta | Esito |
|---|---|
| Busti a mezzo petto, senza braccia incrociate | Busti 16/16 terminano alla riga 1299 (`chest_cut`, `BUST_CHEST_Y` 1300). Nessun avambraccio. [Certo] |
| Distinzione uomo very-slim / slim / medium | very-slim↔slim 20,8 % (era 3,8 %); slim↔medium 7,4 %. Tutte le 14 coppie sopra la soglia del 6 % (`build_difference.txt`). [Certo] |
| Tatuaggio uomo very-full | Rimosso (QA pass), texture del braccio imperfetta. |
| Macchie sulle gambe femminili | Bande di posterizzazione eliminate: selezione della pelle morbida nella finitura V3 (`SOFT_SKIN_WEIGHT`) e `level_legs` 0,6. Resta una banda leggera sotto l'orlo. |
| Anello chiaro attorno ai capelli (presente da V5) | Rimosso su tutte le figure intere (`head_outline`). |
| "Etichetta" sull'orlo della maglia | Era un buco dovuto al keying: corretto con `gen_marks` prima del keying. |
| Collo uomo very-slim (seamLine 10,5, fail) | Ora review (seamLine sotto soglia, regionDE_neck 5,97). La rigenerazione con `neck_keep` 0 è stata interrotta per memoria esaurita: l'immagine finale usa il ritocco del collo precedente. |

**Regressioni trovate e annullate nella sessione:**
- `match_below_cut` faceva salire regionDE_neck degli uomini fino a 7,3 (fail): ora si applica solo alle donne.
- `level_legs` a 0,3 portava skinDE delle donne curvy e full a 6,1–6,5 (fail): ora è a 0,6.
- `keep_skin_median` annulla la deriva di tono introdotta dai passaggi locali.

## F3 — 8 corporature distinte per genere
- 14/14 coppie adiacenti sopra il 6 % (1 − IoU delle sagome).
- Minimi: uomo stocky↔full 6,7 % e donna curvy↔full 8,1 %. [Certo]

## F5 — deliverable
Tutti i file sono in `scripts/avatar/reports/body_v6/`.
- **Tavole a 8 corporature**, con etichette QA e verdetto visivo: `m_full.jpg`, `f_full.jpg`, `m_wbust.jpg`,
  `f_wbust.jpg`.
- **Prima/dopo V5 → V6** sulle immagini corrette: `before_after_v5_v6.jpg`.
- **Anteprima interattiva per iPhone:** `selector_preview_v6.html`.
  - Selezione di genere e corporatura, interruttore busto / figura intera.
  - Zoom su volto, collo, mani e pelle.
  - Indicatori ✓ / ⚠ ed esito "Usabile / Da rivedere" con la nota.
  - Verificata in Chromium con viewport iPhone 13: nessun errore in console. Non provata su un iPhone reale.

## F6 — kit evolv-app (branch motore, commit 5e83b76 / 1f28847 / 50eeabf)
- **Motore:** `chestY` opzionale per i busti (`BUST_CHEST_Y = 1300`).
  - Il comportamento precedente resta identico byte per byte.
  - Test: 142/142; tsc e typecheck OK.
- **Nuovo frame busto** `256 20 1024 1280`. Rispetto a prima la testa scende di 128 px (uomo) e 83 px (donna).
  **Decisione da prendere.**
- **Allineamento:**
  - busti 0 px;
  - figure intere con un'affine per corporatura 0 px;
  - con un'affine unica per genere: uomo ≤1 px, donna fino a 6 px, con possibile salto di 12 px della testa durante
    la dissolvenza.
- **Memoria:**
  - busti 6,6–8,9 MB nel livello pieno, 3,7–5,0 MB nel livello md;
  - figure intere 4,3–7,7 MB.
  - Con una cache di 48 MB i busti nel livello pieno causano 9 espulsioni: usare il livello md sui telefoni con poca
    memoria.
- **Copia di prova dell'app (f20edca, usa e getta):**
  - typecheck OK;
  - test del motore 151 passati / 7 saltati;
  - test mobile 61/61.
  - Non verificato su dispositivo. Motion System non modificato.
- Le basi V6 restano di validazione: non importarle come asset di produzione finché le figure intere sono
  "da rivedere".

## F7 — prova di personalizzazione modulare (`f7_customization.jpg`)
- **Fatto, ricolorando per maschera su 4 busti e 2 figure intere:**
  - pelle chiara / scura;
  - capelli castano chiaro / rossi;
  - maglia blu / rossa / grigia;
  - pantaloncini grigi / verdi.
- **Difetti visibili della prova:**
  - sui busti maschili larghi il colore della maglia invade il collo;
  - sulle figure intere la maglia ricolorata finisce con un taglio orizzontale e lascia una banda nera in vita.

  La maschera del capo è approssimativa: è una prova di fattibilità, non un risultato utilizzabile.
- **Non dimostrabili:** cambio di acconciatura (forma), scarpe e accessori, perché non esiste l'arte.
  - Le figure sono a piedi nudi.
  - Il V5 non ha crop + barba corta né coda di cavallo.

## Prossimi passi (in ordine)
1. Su GPU: inpainting locale di mascella e collo (figure intere) e delle ginocchia (uomo). Rigenerare f very-full.
2. Rifare QA e revisione visiva su fondo chiaro **e** scuro.
3. Decidere il nuovo frame dei busti, poi l'integrazione Sonnet (vedi report).
