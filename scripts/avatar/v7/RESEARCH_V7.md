# V7 — Ricerca tecnica e licenze (12 dicembre 2026)

## Come sono state verificate le licenze

- **Verificato:** per ogni modello ho letto il tag `license:` dall'API di Hugging Face e, per quelli decisivi, la scheda o il file LICENSE.
- **Snippet:** stability.ai, bfl.ai, kaggle.com, lightning.ai, colab e aws non sono raggiungibili da questa sessione. Per quelle pagine i termini vengono da estratti dei motori di ricerca delle pagine ufficiali.
- **Non verificato:** quello che non ho potuto controllare su una fonte primaria è marcato così.
- **Da far confermare a un legale prima del lancio:** tutto ciò che è marcato "da confermare".

## Modelli di immagine e modifica

| Modello | Licenza | Pesi in uso commerciale | Output commerciali | Note |
|---|---|---|---|---|
| **FLUX.2 [klein] 4B** (`black-forest-labs/FLUX.2-klein-4B`) | **Apache-2.0** (scheda + LICENSE.md letti) | Sì | Sì | Testo→immagine e modifica con più riferimenti; ~13 GB VRAM; **gira sulla CPU di questa sessione** (3,5 min a 768×1536) |
| FLUX.2 [klein] 9B, FLUX.2 [dev], FLUX.1 [dev] / Fill / Kontext | FLUX Non-Commercial | **No** | Trappola: la clausola sugli output dice "anche commerciale", ma *eseguire* il modello è consentito solo per scopi non commerciali | Servirebbe una licenza BFL a pagamento |
| FLUX.1 [schnell] | Apache-2.0 | Sì | Sì | Pelle "cerosa" |
| **Qwen-Image / -2512** | Apache-2.0 | Sì | Sì | 20B: ~40 GB bf16, non gira qui |
| **Qwen-Image-Edit-2509 / -2511** | Apache-2.0 | Sì | Sì | Il migliore per identità e cambio capi/capelli; servono GPU ≥24 GB o un Mac da 64 GB |
| **Qwen-Image-Layered** | Apache-2.0 | Sì | Sì | Scompone un'immagine in livelli RGBA |
| Qwen-Image-2.1 / 2.1-Turbo | **Qwen RESEARCH License** | **No** | **No** | Trappola: versione più recente con licenza non commerciale |
| Z-Image / Z-Image-Turbo (6B) | Apache-2.0 | Sì | Sì | Fotorealismo, veloce; ~16 GB |
| SDXL base 1.0 / inpainting 0.1 (pipeline V3–V6) | OpenRAIL++-M | Sì | Sì | Restrizioni d'uso (All. A). L'inpainting 0.1 produce una texture "impastata", origine delle macchie |
| RealVisXL V5 | OpenRAIL++ | Sì | Sì | Ripiego SDXL |
| SD 3.5, SDXL-Turbo | Stability Community License | Solo sotto 1 M$ di fatturato annuo, con registrazione | come sopra | Da evitare per un prodotto che vuole crescere |
| HunyuanImage 2.1/3.0 | Tencent Community | Condizionale | Condizionale | **Non valida in UE e UK** |
| MiniMax-H3-Image, Krea 2 | Community con tetti | Condizionale | Condizionale | Esclusioni geografiche o tetti di fatturato |
| Juggernaut XI v11 | CC BY-NC-ND | **No** | **No** | |

## Identità, ControlNet, livelli

| Strumento | Licenza | Uso commerciale | Nota |
|---|---|---|---|
| **Modelli insightface** (antelopev2, buffalo_l) | Solo ricerca non commerciale | **No** | Rende inutilizzabili **InstantID, PuLID, IP-Adapter-FaceID, PhotoMaker V2, InfiniteYou**, anche quando il loro codice è Apache |
| IP-Adapter (h94, encoder CLIP) | Apache-2.0 | Sì | Identità debole |
| UNO / USO / ACE++ | Basati su FLUX.1-dev | **No** | |
| xinsir controlnet-union SDXL | Apache-2.0 | Sì | |
| thibaud openpose SDXL | "other" (rimanda a OpenPose CMU) | Rischioso | |
| InstantX Qwen-Image ControlNet Union | Apache-2.0 | Sì | |
| BiRefNet (già in uso) | MIT | Sì | |
| SAM 2.1 | Apache-2.0 | Sì | |
| RMBG-1.4 / 2.0 | Non commerciale | **No** | |
| IDM-VTON, OOTDiffusion, CatVTON, FitDiT | CC BY-NC-SA | **No** | Prova virtuale dei capi |
| Leffa | MIT (preprocessori da confermare) | Sì, probabilmente | Base SD1.5 |
| HairFastGAN | MIT, ma include StyleGAN FFHQ (NVIDIA NC) | Rischioso | |

## Piattaforme di calcolo gratuite

| Opzione | Uso commerciale degli output | Esito |
|---|---|---|
| **CPU di questa sessione cloud** | Nessun vincolo di piattaforma sugli output (contano le licenze dei modelli) | **Funziona:** klein ≈ 3,5 min per figura a 768×1536 |
| **Mac dell'utente** (Apple Silicon) | Hardware proprio: nessun vincolo | **Consigliato** per la produzione (stima 20–60 s per immagine, non misurata) |
| Kaggle Notebooks | Termini: "internal, personal, non-commercial purposes" | **Non adatto** |
| Colab gratuito | Nessuna clausola trovata contro output commerciali. Vietate le interfacce web (ComfyUI/A1111) sui runtime gratuiti | Accettabile solo come codice nel notebook; GPU non garantita |
| HF ZeroGPU | Nessuna clausola specifica | 5 min/giorno: inutile per lavori in serie |
| Lightning AI | "internal business purposes", ambiguo sulle attività commerciali | Da chiarire con loro |
| Modal | Credito $30/mese; probabile carta | Non a costo zero garantito |
| GCP / Azure trial, RunPod, SageMaker Studio Lab | Carta o deposito obbligatori, oppure niente GPU, oppure chiuso ai nuovi utenti | No |

## Basi 3D e sistemi modulari

| Tema | Esito |
|---|---|
| Basi 3D commerciali gratuite | **MPFB2 / MakeHuman** (già in uso): codice GPLv3, asset CC0, render liberi. **Blender:** gli output sono tuoi. **CharMorph:** render liberi, mesh AGPL. |
| Basi 3D da evitare | **SMPL / SMPL-X:** solo non commerciale. **Ready Player Me:** chiuso a gennaio 2026. |
| Sistemi a rig | **Rive:** runtime MIT. **Spine e Live2D:** licenze a pagamento per pubblicare. |
| Memoria iOS | Un livello decodificato pesa w×h×4 byte: 1024×2048 = 8 MiB. Conviene ritagliare ogni livello al suo riquadro, appiattire la composizione e prevedere 3 livelli di risoluzione. |
