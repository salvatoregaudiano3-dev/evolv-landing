# EVOLV — Avatar V7: soluzione di produzione

Branch: `claude/evolv-avatar-v7-production` (da `4fdabb6`). Non è stato fatto nessun merge su main.
Non sono stati toccati evolv-app, il backend né il Motion System.

Ricerca e licenze in dettaglio: `scripts/avatar/v7/RESEARCH_V7.md`.
Campioni: `scripts/avatar/reports/v7/`.

## 0. Verità scomode, prima di tutto

- **Identità maschile nei busti.** Nei busti V7 il volto maschile è riconoscibile ma più stretto e lungo del master. Sembra un fratello, non la stessa persona. Il core lock riporta occhi, sopracciglia e bocca, ma non la forma del viso. Questo **non è risolto**.
- **Validazione limitata.** È stata fatta su 3 figure intere e 2 busti, non sulle 8 corporature per genere.
  - Le metriche QA V6 non sono ancora state eseguite sulle immagini V7.
  - I busti sono scontornati ma non ancora registrati sul canvas busto (chestY 1300).
- **Posa della donna.** La f medium ha IoU della silhouette 0,81 rispetto al layout: braccia e gambe si spostano un po'. Gli ancoraggi della testa restano corretti (errore 2 px).
- **Tempi.** Sulla CPU di questa sessione servono circa 3,5 minuti per immagine a 768×1536. La produzione completa richiede ~76 ore di macchina. Fattibile, ma lenta. I tempi su Mac non sono stati misurati.

## 1. Perché il metodo V3–V6 non poteva convergere

[Certo] Il volto master veniva incollato sopra un collo generato separatamente, più largo della mandibola del master. Il gradino al collo e il "box" sono quindi strutturali, non un problema di parametri.

[Certo] Le macchie sulle ginocchia nascono dalla texture di SDXL inpainting 0.1. Altre iterazioni sulle stesse 32 immagini avrebbero spostato il difetto, non eliminato la causa.

## 2. Alternative confrontate (sintesi)

| Opzione | Qualità e coerenza | Licenza commerciale | Gira qui (CPU) | Verdetto |
|---|---|---|---|---|
| FLUX.2 [klein] 4B, multi-reference | Alta, un solo passaggio senza cuciture | Apache-2.0 ✅ | Sì, ~50 s/step a 768×1536 | **Scelto** |
| Qwen-Image-Edit-2511 (+ Lightning) | Molto alta, editing e identità migliori | Apache-2.0 ✅ | No (20B, serve GPU o Mac ≥ 64 GB) | Upgrade |
| Qwen-Image-Layered | Livelli RGBA nativi | Apache-2.0 ✅ | No | Upgrade per i livelli |
| Z-Image-Turbo + ControlNet Union | Buona, veloce | Apache-2.0 ✅ | Lento | Alternativa |
| SDXL inpaint + ControlNet (V6) | Cuciture, macchie | OpenRAIL++ ✅ | ~80 min/img | Abbandonato |
| FLUX.1-dev / Kontext / FLUX.2-dev / klein-9B | Alta | **Non commerciale** ❌ | — | Escluso |
| InstantID / PuLID / PhotoMaker / InfiniteYou | Identità forte | insightface **NC** ❌ | — | Escluso |
| IDM-VTON / CatVTON / OOTDiffusion / FitDiT (try-on) | Abiti realistici | CC BY-NC-SA ❌ | — | Escluso |
| RMBG 1.4 / 2.0 | Scontorno | **NC** ❌ | — | Escluso: si usa BiRefNet (MIT) o il key su fondo grigio |
| 3D MPFB2 / MakeHuman come guida | Proporzioni esatte | Asset CC0, output dell'utente ✅ | Sì | **Mantenuto** come guida |
| SMPL-X | — | NC ❌ | — | Escluso |
| Ready Player Me | — | Chiuso a gennaio 2026 | — | Escluso |

Piattaforme gratuite:

| Piattaforma | Esito |
|---|---|
| Kaggle | Termini "non-commercial" ❌ |
| Colab free | Consentito solo codice da notebook, niente web UI ⚠️ |
| ZeroGPU | 5 min al giorno, insufficiente |
| GCP, Azure, RunPod, Modal | Carta o deposito richiesti |
| Mac dell'utente o questa CPU | Commercialmente puliti ✅ |

## 3. Soluzione raccomandata — pipeline V7

1. **Guida 3D (riuso del lavoro V6).** I layout V6 forniscono corpo MPFB2 e posizione della testa, su grigio 225.
2. **Unify.** Una passata di FLUX.2 klein 4B con due riferimenti: layout V6 e busto master su grigio. 4 step, guidance 1.0.
   - Testa, collo e corpo nascono insieme, quindi non c'è più nessuna incollatura.
   - Script: `scripts/avatar/v7/klein_run.py`, a memoria scaglionata: encoder e transformer non sono mai in RAM insieme, picco sotto 15 GB.
3. **Core lock dell'identità** (`v7/core_lock.py`).
   - Template matching della zona occhi–bocca del master (senza insightface).
   - Incollo ellittico sfumato del solo nucleo del volto, più un allineamento colore in Lab.
   - Il bordo cade dentro la pelle generata, quindi non c'è gradino.
4. **Scontorno e registrazione** (`v7/post_v7.py key/register`). Key sul fondo grigio, poi scala e traslazione sul canvas V6 (testa, piedi, asse).
   - Gli ancoraggi del motore restano validi.
5. **Livelli modulari** (`v7/post_v7.py layer`). Editing klein ("cambia outfit", "cambia capelli") sulla base.
   - La differenza con la base dà la maschera; il risultato è un RGBA ritagliato al box, più l'offset.
6. **Base neutra consigliata.** Canotta aderente e slip come strato sotto; maglietta e pantaloncini diventano livelli. Così un capo più piccolo non scopre l'abito della base.
7. **Upgrade identità** (opzionale; serve GPU o un Mac ≥ 32–64 GB):
   - Qwen-Image-Edit-2511 come editor, oppure
   - LoRA d'identità addestrata sui master (Apache).

Come la V7 risolve i difetti alla radice:

| Difetto | Causa V6 | V7 | Stato |
|---|---|---|---|
| Discontinuità viso/collo | Incollo del master su collo estraneo | Generazione unica | [Certo] risolto nei 3 campioni interi (anche su fondo chiaro) |
| Pelle incoerente | Due modelli e due passaggi | Un modello, un passaggio, più mean-shift Lab sul core | [Certo] nei campioni |
| Ginocchia | Texture SDXL inpaint | klein | [Certo] naturali su m e f medium; su m very-full ombre più scure ma plausibili |
| Sovrapposizione capi | Abiti dipinti sul corpo | Base neutra e capi come livelli | [Probabile]: provato con 1 outfit, non ancora con la base neutra |
| Identità | Paste a cesoia | Riferimento master e core lock | [Probabile] per figure intere e busto f; **aperto** per il busto m |
| Modularità | Nessuna | Livelli da edit diff | [Certo] con 1 outfit e 1 capigliatura |
| Memoria iPhone | — | RGBA ritagliati, composito appiattito, 3 tier | [Probabile]: calcolo, non misurato su un device |

## 4. Risultati della validazione (eseguiti davvero, su questa CPU)

| Campione | Esito | Metriche |
|---|---|---|
| Uomo intero medium | Collo continuo, ginocchia naturali | IoU silhouette 0,926; errore top testa 0 px |
| Uomo intero very-full | Corporatura preservata (larghezze entro 1–5 %) | IoU 0,947; 0 px |
| Donna intera medium | Collo continuo; posa di braccia e gambe leggermente diversa | IoU 0,81; 2 px |
| Busto m | Volto "fratello" anche dopo il core lock | match 0,87–0,90 |
| Busto f | Molto vicino al master dopo il core lock | — |
| Cambio outfit (m) | Viso e posa invariati | Livello 17,7 % del canvas; drift fuori dal livello: media 1,59, p99 11,08 ΔE |
| Cambio capelli (f) | Viso preservato | Drift: media 2,11, p99 7,6 ΔE |

Il drift p99 di circa 11 ΔE fuori dal livello va tagliato dalla maschera; non va composto. Per questo i livelli si salvano ritagliati e si compongono solo dentro la maschera.

Tempi misurati:

| Lavoro | Tempo |
|---|---|
| klein 512×1024 | 53 s |
| klein 768×1536 con 2 riferimenti | ~210 s |
| Busto 1024×880 | ~175 s |
| Pipeline V6 SDXL (confronto) | ~80 min per immagine |

## 5. Compatibilità con il motore esistente

- Stesso canvas 1024×2048 e stessi ancoraggi per corporatura grazie alla registrazione. Busti: 1536 di larghezza, chestY 1300 (5e83b76).
- I livelli sono RGBA ritagliati con offset del box, come nel manifest raster attuale: nessuna modifica di formato.
- Il branch del motore `claude/evolv-avatar-engine-bust1536` (5e83b76 / 50eeabf) non è stato toccato.
- [ipotesi] Per lo swap basta sostituire i PNG e rigenerare il manifest. Non verificato end-to-end con le immagini V7.

## 6. Produzione completa: volumi, tempi, costi

| Voce | Quantità |
|---|---|
| Basi | 8 corporature × 2 generi × 2 viste = 32, × ~5 toni di pelle (edit klein o tinta del motore) |
| Capi | ~20 × 32 |
| Capigliature | ~10 × 2 generi × 2 viste (testa condivisa fra corporature dopo la registrazione) |
| Totale | ≈ 850 immagini, ≈ 1300 run con gli scarti |

Tempi:
- **Questa CPU:** ~3,5 min per run, ≈ 76 h di macchina (in sessioni successive).
- **Mac Apple Silicon:** [ipotesi] 20–60 s per run, ≈ 8–20 h; da misurare.
- **GPU gratuita:** solo Colab come notebook. Uso commerciale degli output: i termini non lo vietano esplicitamente, ma rischio [ipotesi].

Costo: **0 €**. Tutti i modelli sono Apache, MIT o CC0.

## 7. Procedura per completare gli asset

1. **Gate identità** (prima di tutto): 8 busti m e 8 busti f con klein e core lock; revisione visiva contro il master.
   - Se il busto m resta "fratello", passare all'upgrade (Qwen-Image-Edit-2511 o LoRA) su Mac o GPU.
2. Base neutra (canotta e slip) per le 32 combinazioni corporatura × vista; key, register, QA V6 (soglie invariate) e revisione visiva.
3. Toni di pelle sulle basi approvate.
4. Capi come livelli: un edit per capo per corporatura, poi `post_v7.py layer`, poi QA del drift.
5. Capigliature come livelli sulla testa registrata.
6. Export a 3 tier (sm/md/lg), manifest e kit del motore, test su un iPhone reale.
7. Checkpoint GitHub a ogni lotto; produzione massiva solo dopo l'approvazione del gate 1.

## 8. Cosa serve dall'utente

- Autorizzazione ad avviare il gate identità (16 busti, ~1 h su questa CPU).
- Facoltativo: specifiche del Mac (chip, RAM) per misurare i tempi reali ed eventualmente usare Qwen-Image-Edit-2511.
- Decisione sulla base neutra (canotta e slip) come standard della V7.
