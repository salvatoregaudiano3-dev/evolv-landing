# EVOLV — Lotto sperimentale V5: verifica di fattibilità (T1–T6)

_Dicembre 2026. Serve a dimostrare che il sistema modulare funziona prima di produrre centinaia di immagini.
Prompt composti, pronti da incollare: [`AVATAR_V5_LAB_PROMPTS.md`](AVATAR_V5_LAB_PROMPTS.md), generati da script.
Contratto tecnico: [`AVATAR_V5_CONTRACT.md`](AVATAR_V5_CONTRACT.md). Piano: [`AVATAR_INCLUSIVE_PLAN.md`](AVATAR_INCLUSIVE_PLAN.md) §8.
Questo lotto sostituisce, per ora, il lotto 1 di `AVATAR_CHATGPT_BRIEF.md`: le immagini prodotte qui ne riusano i nomi e i prompt._

## 1. Il lotto minimo: 53 immagini (uomo 24, donna 29)

| Gruppo | Uomo | Donna | Test |
|---|---|---|---|
| Testa di riferimento p01, capelli corti, tono master | `m_bust_face_p01~warm` | `f_bust_face_p01~beige` | tutti |
| Basi busto: esile, media, robusta | `{g}_bust_base_{very-slim, medium, very-full}` (3) | idem (3) | T4 busto, collo |
| Basi figura intera: molto esile, esile, media, robusta, molto robusta | `{g}_full_base_{very-slim, slim, medium, full, very-full}` (5) | idem (5) | T4, T6, T3 |
| Outfit predefinito sulle 5 corporature | `{g}_full_outfit-default_{…5}` (5) | idem (5) | T3, adattamento dei capi |
| T-shirt nel busto su 3 corporature | `{g}_bust_top_tee~{very-slim, medium, very-full}` (3) | idem (3) | adattamento dei capi nel busto |
| Toni p01: fair, deep | 2 | 2 | T1, T2 |
| Preset p02 nel tono master | 1 | 1 | T1 |
| p02 in fair e in deep | 2 | 2 | T1 (**solo controllo**) |
| Base media in deep | `m_full_base_medium~deep` | `f_full_base_medium~deep` | T2 (**solo controllo**) |
| Capelli castano medio | `m_bust_hair_shoulder` | `f_bust_hair_long`, `f_bust_hair_bob` | riuso busto → figura intera, T5 |
| Riferimenti colore capelli | — | `f_bust_hair_long~{platinum, jet}` | T5 |
| Controllo colore capelli | — | `f_bust_hair_bob~{platinum, jet}` | T5 (**solo controllo**) |

**Riusabili in produzione:** 45 su 53, perché sono asset del lotto 1 e dei lotti successivi. Le 8 immagini "solo controllo" servono a misurare: diventano asset solo se il test fallisce e si passa ai render per tono o colore.

**Perché questi numeri e non meno:**
- **T3 e T6** confrontano una corporatura **derivata** con una **reale**, quindi serve la corporatura intermedia vera:
  - `slim` tra `very-slim` e `medium`;
  - `full` tra `medium` e `very-full`, per il lato robusto, dove la deformazione è più incerta.
- **T1, T2 e T5** confrontano un colore derivato con lo stesso soggetto reso davvero nel colore bersaglio. Senza quel controllo il test non è oggettivo.
- **Toni e colori estremi:** sono quelli che hanno fallito con il metodo precedente (deep e porcelain per la pelle, chiari e jet per i capelli). Se passano questi, i toni intermedi sono [Probabile] più facili.
- **T5 solo sulla donna:** i capelli lunghi offrono più superficie da misurare. L'uomo segue se passa.

## 2. Ordine di produzione a ondate: niente immagini inutili

| Ondata | Immagini (per genere) | Cancello prima di proseguire |
|---|---|---|
| **1 — Riferimento** | testa p01, `bust_base_medium`, `full_base_medium`, `full_outfit-default_medium` (4 per genere) | **G1:** import senza rifiuti (tela, alfa o sfondo, allineamento); volto della testa invariato rispetto alla master (QA `faceChange` ≤ 4); innesto della testa sulla base media con residuo e giunzione entro le soglie T4. Se G1 fallisce si correggono i prompt, non si producono altre immagini. |
| **2 — Corporature** | le altre basi (2 busto + 4 intere), 4 outfit, 3 t-shirt | T3, T4, T6 |
| **3 — Volti e toni** | p01~fair, p01~deep, p02, p02~fair, p02~deep, base media~deep | T1, T2 |
| **4 — Capelli** | m: shoulder · f: long, bob e 4 colori | T5, riuso dei capelli nella figura intera |

Le ondate 2, 3 e 4 sono indipendenti tra loro: dopo G1 si possono produrre in parallelo.

## 3. Come allegare le master

- **Testa p01:** si genera **solo** dalla master originale del genere, `art/avatar/masters/{g}_bust_master.webp`. Le master originali restano intatte; la nuova testa viene salvata come file a parte.
- **Tutto il resto:** si genera dalla testa p01 o da un'immagine del lotto, come indicato in `AVATAR_V5_LAB_PROMPTS.md` alla voce "Allegare".
- **Basi intere diverse da `medium`:** si allega anche `{g}_full_base_medium.png`, così testa e linea dei piedi restano identiche.

## 4. Soglie di accettazione oggettive

Valori in `scripts/avatar/v5_thresholds.json` (fa fede il file: questa tabella lo riassume). Per T4 la zona `review` vale per ogni misura fino a 1,5 × la soglia (`reviewFactor`). Ogni test dà uno di quattro esiti:
- `pass`;
- `review` (zona grigia: decide la revisione a vista);
- `fail`;
- `missing-input`, che elenca i nomi dei file mancanti e non vale mai come promozione.

| Test | Misura | pass | review | fail |
|---|---|---|---|---|
| **Ingresso** (ogni file) | tela 2:3 (busto) o 1:2 / 2:3 (figura intera); alfa o sfondo piatto scontornabile; registrazione sul riferimento; QA geometrico V4 | tutte le soglie | — | rifiuto con motivo |
| **T1** tono testa | ΔE medio per fascia di luminanza, derivato contro reale, sulla pelle del viso | media delle 5 fasce ≤ 2,3, nessuna fascia oltre 4,0, fuori gamut ≤ 0,5 %, rapporto σL in [0,85, 1,15] | nessuna fascia oltre 4,0 e fuori gamut ≤ 0,5 %, ma media oltre 2,3 o σL fuori intervallo | altrimenti |
| **T2** tono corpo | idem, sulla pelle del corpo (braccia, gambe, collo) | idem | idem | idem |
| **T3** capi tra corporature | sovrapposizione dell'alfa del capo, derivato contro reale | ≥ 0,97 | 0,94–0,97 | < 0,94 |
| | grana del tessuto (rapporto) | ≤ 2,0 | — | > 2,0 |
| | deformazione locale (valori singolari della jacobiana) | entro ±8 % | — | oltre |
| | intimo della base scoperto | ≤ 0,2 % | — | oltre |
| | capo fuori dalla silhouette (+3 px) | ≤ 1 % | — | oltre |
| **T4** testa innestata | residuo di registrazione del volto (RMS) | ≤ 1,0 px (figura intera), ≤ 1,5 px (busto) | fino a 1,5 × ogni soglia T4 | oltre |
| | coerenza della scala dell'innesto tra corporature | ±3 % | — | oltre |
| | rapporto testa / altezza, innesto contro testa propria della base | ±4 % | — | oltre |
| | giunzione del collo (fascia di 6 px) | ΔE medio ≤ 3,0, massimo ≤ 6,0 | — | oltre |
| | continuità del collo \|l_testa − l_corpo\| / l_corpo | ≤ 0,06 | — | oltre |
| | testa della base visibile fuori dall'innesto | ≤ 0,5 % dell'area della testa | — | oltre |
| **T5** colore capelli | ΔE di validazione, derivato contro reale; bruciati; fuori gamut | ≤ 2,3; ≤ 0,5 %; ≤ 5 % | ΔE ≤ 4,0 | altrimenti |
| **T6** corporatura graduale | sovrapposizione della silhouette, metà strada contro reale | ≥ 0,95 | — | < 0,95 |
| | deformazione fuori dalle zone bloccate | ≤ 8 % | — | oltre |
| | testa, mani e piedi | spostamento rigido, residuo ≤ 1 px | — | oltre |
| **Revisione a vista** (sempre) | identità, stile, dignità della postura, mani e piedi, pieghe | nessun difetto visibile a 1:1 su iPhone | — | difetto |

Le soglie T1, T2 e T5 sono quelle di V4-B (`AVATAR_COLOUR.md`).
- [ipotesi] Due render indipendenti dello stesso soggetto possono differire già di qualche ΔE. Per questo esiste la fascia `review`: un `fail` per poco margine va riletto sui fogli di confronto prima di essere accettato come verdetto finale.

## 5. Importazione e laboratorio

```
python3 -I scripts/avatar/import_batch.py --from ~/Downloads/v5_ondata1.zip --dry-run   # piano: riconosce i nomi V5, padding 2:3, sfondo
python3 -I scripts/avatar/import_batch.py --from ~/Downloads/v5_ondata1.zip             # importa come `experimental`
python3 -I scripts/avatar/v5_lab.py                                                     # T1–T6: verdicts.json, LAB_REPORT.md, fogli di confronto
python3 -I scripts/avatar/v5_lab.py --promote                                           # solo dopo i verdetti: experimental → ok
```

- Gli asset `experimental` non compaiono mai nello studio pubblico.
- In modalità dev, l'interruttore "V5 lab (experimental)" li mostra per la revisione a vista.

## 6. Quali verifiche richiedono nuove immagini

| Verifica | Senza immagini nuove (oggi) | Con immagini nuove |
|---|---|---|
| Codice di importazione, padding, nomi, scontorno | ✅ test sintetici | — |
| Motore: testa e corpo indipendenti, trasformazioni, stati | ✅ test sintetici (manifest di prova) | — |
| Metriche del laboratorio, cioè che misurino ciò che dicono | ✅ test sintetici (trasformazioni note da recuperare) | — |
| **T1–T6, cioè le ipotesi stesse** | ❌ impossibile: un test sintetico dimostra il codice, non che ChatGPT produca immagini compatibili | **tutte** |
| Giunzione reale del collo, prospettiva busto contro figura intera | ❌ | ondata 1 (G1) e ondata 2 |
| Rendering su iPhone e React Native | ❌ | dispositivo reale, non immagini |

**Ogni ipotesi T1–T6 richiede necessariamente immagini nuove.** Il lavoro senza immagini prepara solo gli strumenti per misurarle.

## 7. Cosa decide ogni esito

| Esito | Conseguenza sul piano (`AVATAR_INCLUSIVE_PLAN.md` §2.8) |
|---|---|
| T4 pass | testa riusata in tutte le viste; i capelli non si moltiplicano per vista |
| T4 fail | capelli, barbe e accessori della testa anche per la figura intera (+40 per genere) |
| T3 pass (entrambi i lati) | capi su 5 corporature ancora |
| T3 fail sul lato robusto | capi su 6–8 corporature (+16–48 per genere) |
| T6 pass | controllo "−/+" possibile in v2 (estensione E8) |
| T6 fail | solo 8 corporature discrete |
| T1 / T2 pass | 9 render di tono per genere invece di circa 216 |
| T1 / T2 fail | render per preset × tono e per base × tono |
| T5 pass | 11 riferimenti colore invece di 220 render per genere |
| T5 fail sulla famiglia chiara | +20 sorgenti bionde per genere |
| T5 fail totale | render per stile × colore |
