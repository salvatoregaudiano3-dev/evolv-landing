# EVOLV Avatar V7.1: licenze verificate per componente

Le licenze di codice, pesi, asset e dataset sono verificate separatamente.
Un repository di codice MIT o Apache **non** rende commerciali i pesi che scarica.

Fonti primarie consultate il 2026-12-13: API di Hugging Face (`cardData.license`), file `LICENSE.md` e `README.md` del repository del modello, metadati PyPI.

Legenda:
- [Certo] = letto nella fonte primaria;
- [Probabile] = interpretazione ragionevole;
- [ipotesi] = da verificare con un legale.

## 1. Pesi dei modelli (ciò che genera i pixel)

| Componente | Dove | Licenza | Uso commerciale | Note |
|---|---|---|---|---|
| FLUX.2 [klein] 4B: transformer, VAE, scheduler | `black-forest-labs/FLUX.2-klein-4B`, revisione `e7b7dc27…` | Apache-2.0: `cardData.license`, tag `license:apache-2.0`, `LICENSE.md` = testo Apache 2.0 [Certo] | Sì [Certo] | Il README, al punto 5, dice "Open weights available for commercial use under the Apache 2.0 license" e precisa che nulla nella scheda modifica la licenza [Certo]. Il modello non è gated [Certo] |
| Encoder di testo e tokenizer: Qwen3 (architettura `Qwen3ForCausalLM`), dentro lo stesso repository | come sopra | Coperto dallo stesso LICENSE Apache-2.0; l'originale `Qwen/Qwen3-4B` è a sua volta Apache-2.0 [Certo] | Sì [Certo] | — |
| **Non** usati e **non** commerciali | FLUX.2 [klein] 9B, FLUX.2-dev, FLUX.1-dev, Kontext | FLUX Non-Commercial [Certo, sessione V7] | No | Esclusi |

Avvertenze sul modello klein 4B:
- Il README invita a usare filtri NSFW e watermark (punti 5 e 6): sono un incoraggiamento, non una condizione della licenza [Certo].
- Il punto 7 cita le "Usage Policy" di BFL per gli utenti commerciali: [Probabile] riguarda la licenza commerciale self-hosted e l'API di BFL, non i pesi Apache. In ogni caso vieta solo contenuti illeciti, che qui non c'entrano.

## 2. Codice

| Componente | Licenza | Distribuito con l'app? |
|---|---|---|
| diffusers, transformers | Apache-2.0 (PyPI) [Certo] | No: solo in produzione degli asset |
| torch | BSD-3 [Probabile, licenza nota] | No |
| numpy, scipy, scikit-image | BSD [Probabile] | No |
| opencv-python | Apache-2.0 [Probabile] | No |
| Pillow | MIT-CMU (HPND) [Probabile] | No |
| Script EVOLV (`scripts/avatar/v7/*.py`) | dell'utente | No |
| MPFB2 / MakeHuman (guide di corporatura V6) | codice GPLv3; asset CC0 [Certo, sessione V7] | No: si usano solo i render, che appartengono all'utente. La GPL riguarda la distribuzione del codice, non le immagini prodotte |
| Motore avatar (TypeScript, già in evolv-app) | dell'utente | Sì, invariato |

## 3. Asset

| Asset | Origine | Diritti |
|---|---|---|
| Master del volto (`art/avatar/masters/*_bust_master.webp`) | Generati con ChatGPT/OpenAI | I termini OpenAI assegnano gli output all'utente [Probabile]. Per un uso commerciale con persone realistiche conviene confermare che il volto non riproduca una persona reale [ipotesi] |
| Basi, livelli e toni V7.1 | Generati localmente con klein 4B a partire da master e guide MPFB2 | Output di un modello Apache-2.0 su input dell'utente. Nessuna clausola sugli output restringe l'uso [Certo per la licenza; la tutelabilità come opera dipende dalla giurisdizione: ipotesi] |
| Colori degli occhi | `colour.py`, ricolorazione dei master | Come i master |

## 4. Dataset

- **Nessun dataset è stato usato o scaricato per V7.1.** Non c'è addestramento né LoRA [Certo].
- I dati di addestramento di klein non sono pubblicati. Il README dice solo che sono stati filtrati per NSFW e CSAM [Certo]. Il rischio residuo di provenienza dei dati di training è comune a tutti i modelli generativi e non dipende dalla licenza Apache [ipotesi: valutazione legale].
- **Upgrade futuro** (LoRA d'identità): se si addestrasse una LoRA, il dataset sarebbe composto solo dai master e dai render dell'utente. Non si userebbero dataset di terzi.

## 5. Piattaforme

- Produzione su questa macchina o sul Mac dell'utente: nessun vincolo di piattaforma [Certo].
- Kaggle è escluso: i termini sono "non-commercial" [Certo, sessione V7].
- Colab gratuito è possibile solo come notebook, con il rischio sui termini indicato in `RESEARCH_V7.md`.

## 6. Obblighi da valutare con un legale (non bloccanti per la produzione)

- AI Act UE, art. 50 (trasparenza dei contenuti sintetici): potrebbe richiedere di dichiarare nell'app che gli avatar sono generati con IA [ipotesi].
- Filtri e watermark suggeriti da BFL: non servono per asset prodotti internamente, senza prompt degli utenti finali [Probabile].
