# EVOLV — Generazione locale e gratuita degli asset avatar (alternativa a ChatGPT)

_7 dicembre 2026. Prove eseguite in questa sessione su CPU Linux a 4 core e 15 GB di RAM, senza GPU. Strumento: `scripts/avatar/localgen.py`. Foglio delle prove: `scripts/avatar/reports/localgen/prove_dicembre.jpg`._

Etichette di affidabilità:
- **[Certo]** misurato qui;
- **[Probabile]** inferenza forte;
- **[ipotesi]** non provato.

## 0. In sintesi

- **Il problema di ChatGPT si risolve [Certo].** Si modifica solo dentro una maschera e si reincollano i pixel originali fuori.
  - Il viso, la luce e l'inquadratura restano **identici bit per bit**: verificato su ogni prova.
  - ChatGPT invece rigenera l'immagine intera, ed è da lì che nasce la deriva.
- **La corporatura non si ottiene con il prompt [Certo].** Il prompt "plus-size" da solo ha prodotto un corpo medio (foglio delle prove, B).
  - Funziona solo se la sagoma viene imposta geometricamente: deformazione TPS con `warp.py`, poi inpainting a intensità 0,6–0,7 che ripara il risultato (C, D).
- **Il caso estremo resta aperto [Certo].** La corporatura "molto robusta" ottenuta così sembra **massiccia**, non **morbida plus-size**. La vista busto taglia a metà petto e il viso magro della master stona su un corpo grande. Serve la testa p08 "Full", già nel piano. Per la morbidezza serve un vincolo di forma più ricco (§5, passo 2) [ipotesi].
- **Gli strumenti costano zero e hanno licenze compatibili con un'app commerciale [Probabile]:** SDXL Inpainting (OpenRAIL++), BiRefNet (MIT) e il codice esistente. Attenzione alle trappole di licenza del §4.
- **Il numero di immagini non cambia.** Cambia il lavoro: da centinaia di tentativi manuali in chat a un batch notturno, seguito da una scelta tra candidati.

## 1. Prove eseguite

| # | Prova | Esito | Tempo (CPU, 4 core) |
|---|---|---|---|
| 1 | **Rimozione sfondo.** Master su grigio #808080 e su sfondo a gradiente rumoroso, alfa ritrovato e confrontato con quello vero. | IoU 0,993–0,994; errore medio sui bordi 0,08–0,11. isnet, BiRefNet-lite e BiRefNet-portrait sono equivalenti; BiRefNet-lite è il migliore sullo sfondo rumoroso. | isnet 1,2 s; BiRefNet-lite 11 s; portrait 16 s |
| 2 | **Modifica minima.** T-shirt trasformata in canotta (A), con inpainting SDXL solo sulla maglietta. | Riuscita. Pixel fuori dalla maschera identici. Giunzione del collo pulita. Le braccia generate sono credibili ma più calde: ΔE 5,8 rispetto alla pelle del collo, di cui 4,4 di sola tinta. Da correggere con il trasferimento di colore deterministico di `colour.py` [Probabile]. | 239 s (20 passi) |
| 3 | **Corporatura con solo il prompt** (B, "plus-size"). | **Fallita**: corpo medio, il prompt è ignorato. | 250 s |
| 4 | **Corporatura con sola deformazione** (TPS, testa bloccata). | Credibile per ±12 % di larghezza, in 2–3 s. Restringendo, ai bordi della tela si apre un vuoto. Allargando, cambia la larghezza ma non la forma del corpo. | 2–3 s |
| 5 | **Esile: deformazione + inpainting 0,6** (C). | Riuscita: bordi ricostruiti, aspetto naturale. | 143 s |
| 6 | **Molto robusto: deformazione + inpainting 0,7** (D). | Prima versione con una **cucitura visibile** ai lati del collo: la maschera era una linea orizzontale. Corretta con una maschera che segue la mandibola, la giunzione è pulita. Il corpo risulta massiccio e non morbido. | 175–187 s |
| 7 | **Batch completo** (`localgen.py batch`, busto femminile, 8 passi). | La catena funziona: PNG trasparente, viso identico, `candidates.json`. A 8 passi la maglietta **non** è diventata un reggiseno sportivo: è un collaudo della catena, non della qualità. Trovato e corretto un esaurimento di memoria: SDXL e BiRefNet completo non stanno insieme in 15 GB, ora lavorano in due fasi. | 138 s in tutto |

Lo sfondo generato dentro la maschera non è esattamente #808080: nel foglio si vede la banda. Non conta, perché poi BiRefNet lo rende trasparente.

## 2. Architetture a confronto

| Architettura | Fedeltà alle master | Corporature coerenti | Immagini da produrre | Costo e lavoro | Compatibile con V5 | Verdetto |
|---|---|---|---|---|---|---|
| **A. ChatGPT manuale** (oggi) | bassa: rigenera tutto | instabili | 366–625 + tentativi | ore di chat, non automatizzabile | sì | da abbandonare per la produzione |
| **B. SDXL mascherato + deformazione** (questo documento) | **pixel identici fuori dalla maschera** [Certo] | buone per corporature vicine [Certo]; estremi da verificare | stesse 366–625, ma in batch con 2–3 candidati ciascuna | 0 €; ore macchina | **sì: stessi nomi file V5, stesso importatore** | **raccomandata** |
| **C. B + corpo parametrico 3D come guida** (MPFB2/MakeHuman, output CC0, rendering di profondità per ControlNet) | come B | le migliori: la forma viene da un modello 3D con cursori [ipotesi] | come B | Blender da configurare una volta | sì | da aggiungere se il passo 2 del §5 fallisce |
| **D. Avatar 3D in tempo reale** (GLB nell'app) | — | infinite | pochissime immagini | riscrittura del motore e del renderer | **no** | escluso: non è fotorealistico su mobile e richiede di riscrivere il motore |
| **E. Generazione su richiesta per ogni utente** | variabile | variabile | 0 | GPU server a pagamento, latenza | no | escluso |

Le riduzioni del numero di immagini vengono dal piano V5, non dal generatore:
- ricolorazione per tono e colore dei capelli (T1, T2, T5);
- innesto della testa (T4);
- capi deformati tra corporature vicine (T3, T6).

Con B, queste ipotesi si possono verificare **senza ChatGPT**, generando le immagini di controllo in locale.

## 3. Tempi

| Macchina | SDXL inpaint 1024 × 1024, 20 passi | 625 asset × 3 candidati |
|---|---|---|
| Questa CPU (4 core, misurato) | 175–250 s | ≈ 125 h: possibile ma lenta |
| Mac Apple Silicon 16 GB, MPS | M1 ≈ 2–5 min, M2 ≈ 1,5–3, M3 ≈ 1–2 [ipotesi, da fonti pubbliche] | ≈ 30–90 h: 5–10 notti |
| Kaggle, T4 gratuita (≈ 30 h di GPU a settimana) | ≈ 30–50 s [ipotesi] | ≈ 15–25 h: 1 settimana di quota |

La deformazione (2–3 s) e la rimozione dello sfondo (1–11 s) sono trascurabili.

**Avvertenza:** il percorso Mac (MPS) di `localgen.py` è scritto ma **non provato**, perché qui non c'è un Mac.

## 4. Licenze: le trappole

| Componente | Licenza | Uso commerciale |
|---|---|---|
| SDXL Inpainting 0.1 (`diffusers/stable-diffusion-xl-1.0-inpainting-0.1`) | CreativeML OpenRAIL++-M | consentito, con le restrizioni d'uso della licenza [Probabile; la scheda dice "research", da rileggere prima del lancio] |
| BiRefNet (via rembg, `birefnet-general-lite`) | MIT | sì |
| **rembg, modello predefinito `bria-rmbg`** | CC BY-NC | **no**: `localgen.py` lo rifiuta |
| **FLUX.1 Fill / Kontext [dev]** | FLUX Non-Commercial | **no**, nonostante la clausola sugli output |
| **InsightFace** (InstantID, PuLID, IP-Adapter FaceID) | pesi non commerciali | **no**. E non serve: la testa non si rigenera mai |
| **Modelli di virtual try-on** (IDM-VTON, CatVTON, FitDiT) | NC | **no** |
| **SMPL-X** | accademica | **no** |
| MPFB2 / MakeHuman | asset e output CC0 | sì |
| Qwen-Image-Edit 2511, FLUX.2 klein 4B | Apache 2.0 | sì; alternative più pesanti, non provate |

## 5. Procedimento operativo

1. **Installazione:** una volta sola, sul Mac o su Kaggle.
   ```
   python3 -m venv .venv-localgen && . .venv-localgen/bin/activate
   pip install -r scripts/avatar/requirements-localgen.txt
   ```
   Al primo avvio vengono scaricati circa 7 GB di pesi SDXL e 224 MB di BiRefNet-lite.
2. **Pilota di 8 immagini**, al posto dell'ondata 1 di ChatGPT, con le master originali come sorgente:
   - testa p01 a capelli corti, con inpainting nella sola maschera dei capelli;
   - basi busto `medium`, `very-slim` e `very-full`, con deformazione e inpainting;
   - t-shirt sulle tre basi.

   Si giudica con le soglie già scritte in `v5_thresholds.json` (T4, giunzione del collo) e a vista.
3. **Job in JSON:** una riga per asset, con il nome file V5 esatto.
   ```json
   {"name": "m_bust_base_very-full.png", "source": "m_bust_master.webp",
    "warp": {"headY": 700, "profile": [[780,1.18],[860,1.28],[980,1.32],[1100,1.36],[1250,1.4],[1400,1.42],[1536,1.42]]},
    "mask": {"below": 740, "jaw": true}, "strength": 0.7, "steps": 20, "seeds": [1,2,3],
    "prompt": "photorealistic portrait of the same man with a very full-figured build, ... flat grey background"}
   ```
4. **Batch:**
   ```
   python3 -I scripts/avatar/localgen.py batch jobs.json --out ~/evolv_inbox
   ```
   Produce `<nome>__s<seed>.png` (trasparente) e `candidates.json`.
5. **Scelta:** si sceglie un candidato per asset e lo si rinomina con il nome esatto. Poi:
   ```
   import_batch.py --from ~/evolv_inbox → v5_lab.py → --promote
   ```
   È lo stesso percorso del lotto ChatGPT: il motore V5 non cambia.

## 6. Limiti noti

- La **figura intera** non è stata provata: non esiste ancora una master a figura intera.
  - Per generarla in locale si estende il busto verso il basso (outpainting) con una guida di posa o di profondità [ipotesi].
  - Se serve, è il punto in cui un'unica immagine di partenza fatta con ChatGPT ha ancora senso: una sola, non centinaia.
- **Stesso capo su 8 corporature:** il seme non garantisce la coerenza.
  - La via principale resta la deformazione dei capi tra corporature vicine (T3).
  - In alternativa, IP-Adapter Plus (Apache, basato su CLIP) con il capo medio come riferimento [ipotesi].
- **Pelle generata leggermente più calda** (ΔE 4–6): serve il trasferimento di colore dalla pelle del collo. Non ancora integrato.
- **Corpi "morbidi plus-size":** con la vista busto non bastano la deformazione e il prompt. Servono la testa p08 e una guida di forma: profilo più ricco o profondità MPFB2 [ipotesi].
