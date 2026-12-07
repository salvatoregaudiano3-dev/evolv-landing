# EVOLV — Pilota V3: geometria MPFB2 + SDXL sulle master originali (validazione, non produzione)

_7 dicembre 2026. Codice:_
- _`scripts/avatar/pilot_v3.py` (pipeline degli esperimenti);_
- _`scripts/avatar/hybrid.py` (allineamento delle guide, alfa, artefatti, trasferimento dei capi);_
- _`scripts/avatar/mpfb/render_guides.py` e `calibrate.py` (corpi MPFB2 tarati);_
- _`scripts/avatar/mpfb/export_guides.py`._

_Guide compatte nel repository: `art/avatar/guides/`. Fogli: `scripts/avatar/reports/pilot_v3/`._

Etichette di affidabilità:
- **[Certo]** misurato qui;
- **[Probabile]** inferenza forte;
- **[ipotesi]** non provato.

Tutte le prove girano su una CPU a 4 core con 15 GB di RAM, senza GPU, a **25 passi** (qualità piena; la produzione ne userebbe 25–30).

## Sintesi: nessuna immagine del pilota è pronta per la produzione

| Obiettivo | Esito | |
|---|---|---|
| Identità del volto | pixel del viso identici alla master (differenza 0) in tutte le 24 prove | [Certo] |
| Corporature MPFB2 tarate sul catalogo | 75 % delle misure entro ±2 %; 4 scarti tra −6 % e −13 % | [Certo] |
| Distinzione delle corporature **nel busto** | **non visibile**: il busto 1024 px taglia spalle e petto di tutte le corporature | [Certo] |
| Distinzione **a figura intera** | chiara (foglio `builds_mpfb.jpg`); provate solo media e molto piena | [Certo] |
| ControlNet | provata, **peggiora** il risultato: spenta | [Certo] |
| Giunzione testa-collo | **non risolta**: la linea cambia forma ma resta | [Certo] |
| Controlli artefatti | ricalibrati; ora vedono la linea del collo che prima sfuggiva | [Certo] |
| Sfondo e alfa a figura intera | **risolti** nel secondo giro (alfa per chiave grigia pulita) | [Certo] |
| Stesso capo su corporature diverse | t-shirt coerente; trasferimento dalla media: sovrapposizione 0,87–0,96 | [Certo] |
| Alternativa a BiRefNet | chiave grigia nostra; MediaPipe (Apache-2.0) come riserva | [Probabile] |
| Kaggle e Colab | **non approvati** (fonti ufficiali irraggiungibili) | |

**Verdetto dei controlli automatici:** 0 superate, 2 da rivedere, 22 bocciate su 24. La causa principale è la cucitura del collo.

## 1. Corporature MPFB2 tarate sul catalogo del motore

**Cosa è stato fatto [Certo]:**
- Le 8 corporature V5 per genere sono rese con MPFB2:
  - uomo: very-slim, slim, medium, athletic, muscular, stocky, full, very-full;
  - donna: come l'uomo, ma curvy al posto di stocky.
- Le larghezze di spalle, petto, vita e fianchi vengono **tarate automaticamente** sui rapporti del catalogo del motore (`src/avatar-engine/catalog.ts`, `BUILDS`), rispetto a `medium` dello stesso genere.
- Strumenti:
  - `calibrate.py --fit` misura la sensibilità di ciascun target MPFB `torso/measure-*`;
  - poi corregge i pesi in 4 iterazioni.
  - Il risultato è in `scripts/avatar/mpfb/builds_spec.json`; il rapporto per corporatura in `builds_fit_report.json`.
- Le misure vengono prese con le braccia in posa di riposo, così non toccano il busto.

**Esito [Certo]:**
- 64 misure (16 corpi × 4).
- Il 75 % è entro il ±2 % dal catalogo.
- Gli scarti maggiori, tutti dovuti a target arrivati al limite di 1,0:

| Corporatura | Misura | Scarto |
|---|---|---|
| m very-full | spalle | −12 % |
| f muscular | vita | −13 % |
| f full | vita | −10 % |
| m full | vita | −6 % |

Per chiuderli servono altri target MPFB (`torso-scale-horiz`, `stomach`), non ancora provati.

**Allineamento alle master [Certo]:**
- **Testa.** La camera del busto MPFB è posta in modo che testa, occhi e mento cadano sulle ancore della master (residui di 3–21 px).
- **Corpo.** Il profilo di larghezza della corporatura (rapporto MPFB tra corporatura e media, riga per riga) deforma la master. La guida di profondità della corporatura viene poi **rimappata riga per riga sulla sagoma della master deformata**: si adatta la guida alla master, non la master alla guida.
- **Collo maschile.** La rimappatura risolve il collo, che in MPFB era molto più largo della master.
- **Sovrapposizione delle sagome (IoU):**
  - busto: da 0,906 a 0,996 (m very-full);
  - figura intera: da 0,976 a 0,996 (f very-full).

## 2. ControlNet: provata e scartata (per ora)

**Prove A/B [Certo]:** stessa partenza e stesso seme, 15 passi, uomo very-full.

| Variante | Esito |
|---|---|
| senza ControlNet | pelle naturale, giunzione del collo pulita |
| `diffusers/controlnet-depth-sdxl-1.0-small` (OpenRAIL++) a 0,7 e a 0,4 | corpo piatto e "plasticoso"; a 0,7 compaiono "ali" dorate ai lati del collo; a 0,4 un triangolo fantasma sul collo |
| `xinsir/controlnet-depth-sdxl-1.0` (Apache-2.0) a 0,5 | piatto e a blocchi, un rettangolo sul collo |

Fogli: `reports/pilot_v3/ab_controlnet.jpg`.

**Causa probabile [ipotesi]:**
- le ControlNet SDXL sono addestrate sul modello base, non sul modello di inpainting a 9 canali;
- qui girano in bf16 su CPU.

**Su una GPU vera vale la pena riprovare** con SDXL base + inpainting ControlNet. Il codice c'è: `pilot_v3.py --controlnet small|xinsir`.

**Come entra comunque la geometria MPFB2:** con la **partenza a colori**.
- Dentro la maschera, prima della generazione, si dipingono:
  - la sagoma tarata della corporatura, nel colore della pelle del viso;
  - il capo, nel suo colore;
  - l'ombreggiatura dei volumi presa dalla profondità MPFB2 (pancia, petto, braccia).
- SDXL a 0,99 la trasforma in foto.
- **Misurato [Certo]:**
  - partendo dai pixel vecchi, a 0,99 SDXL tiene la t-shirt e la sagoma originali;
  - a 1,0 il modello di inpainting degenera (immagine inutilizzabile, bocciata dai controlli);
  - dalla partenza a colori, a 0,99, segue sagoma e capo.

## 3. Busti: 8 corporature per genere, 25 passi

**Prova [Certo]:** 16 busti (8 per genere), stesso seme e stessa t-shirt nera, partenza a colori, 25 passi; 5–7 minuti ciascuno su CPU.

**Fogli:** `reports/pilot_v3/m_bust.jpg`, `f_bust.jpg`.

**Identità [Certo]:** il riquadro del viso è identico alla master in tutti i 16 (differenza massima 0).

**Le corporature non si distinguono nel busto [Certo].** Misura delle larghezze in pixel:
- alle righe di spalle, petto e sotto, **ogni** corporatura riempie l'intera tela (1023–1024 px su 1024);
- l'unica differenza è al collo e ai trapezi: uomo da 370 a 604 px, donna da 371 a 841 px.

È un limite della tela del contratto V5 (busto 1024×1536, testa fissa), non del metodo. Opzioni, **da decidere tu** perché toccano il contratto del motore:
1. **busto con margine:** testa più piccola nel busto, così le spalle delle corporature piene entrano nella tela; cambia le ancore V5;
2. **corporatura solo a figura intera:** il busto resta uguale per tutti tranne collo e trapezi;
3. **tela più larga** per il busto (es. 1280×1536); cambia il formato V5.

**Giunzione testa-collo [Certo]:** 
- primo giro: maschera a ellisse sotto il mento; sotto la mascella resta una striscia d'ombra della master, con una linea chiara o un gradino visibile (`necks_batch1.jpg`);
- secondo giro: maschera che segue la mascella (`pilot_v3.jaw_mask`). Sull'uomo la linea **sparisce**; sulla donna molto piena compare invece una **banda traslucida** sotto il mento (`necks_rerun.jpg`).
- Conclusione: la giunzione non è risolta. Prossimi tentativi [ipotesi]: fusione a più bande sulla giunzione; generare il collo a risoluzione piena (oggi la finestra è ridotta); in alternativa una sola passata a bassa forza sull'intera zona mento-collo.

## 4. Figure intere

**Prova [Certo]:** uomo e donna, media e molto piena, 25 passi. Fogli `m_full.jpg`, `f_full.jpg` (primo giro) e `rerun_overview.jpg` (secondo giro).

**Primo giro:**
- corpi credibili; il molto pieno si legge come plus-size;
- ma il modello ha dipinto uno sfondo a macchie: l'alfa per chiave falliva (accordo con BiRefNet 0,43–0,62);
- pantaloncini dell'uomo color ruggine invece che neri; posa della donna con mano sul fianco.

**Secondo giro (maschera limitata alla sagoma + 24 px, alfa tagliata sulla guida):**
- **sfondo pulito**, alfa per chiave corretta [Certo];
- pantaloncini neri sull'uomo [Certo];
- restano: t-shirt troppo larga sulla donna media, pantaloncini a due strati grigi, mani dietro la schiena; collo dell'uomo molto pieno chiaro e piatto sotto il mento (bocciato da `seamLine` 12,2).

## 5. Stesso capo su corporature diverse, e controlli automatici

**Stesso capo [Certo]:** la t-shirt è coerente su tutte le 16 corporature (stesso taglio, colore, scollo). Ma nel busto le corporature sono quasi uguali, quindi la prova è debole (§3).

**Trasferimento dalla media (`transfer_test`) [Certo]:** sagoma uomo 0,947–0,989, donna 0,902–0,991; capo uomo 0,905–0,952, donna 0,866–0,961. Fogli `m_tee_transfer.jpg`, `f_tee_transfer.jpg`: a occhio il capo trasferito non si distingue dal generato.

**Controlli automatici (`hybrid.artifacts`), ricalibrati [Certo]:**

| Controllo | Cosa vede | Cambio in V3 |
|---|---|---|
| `blotchPct` | blocchi di pelle di colore anomalo | ora conta solo l'**eccesso sulla master**: la formula precedente segnava il 33 % del collo della master maschile (ombra e barba) |
| `offHuePct` | pixel di pelle con tinta sbagliata | invariato |
| `seamDE` | gradino di colore lungo il bordo alto della modifica | invariato |
| `seamLine` (nuovo) | **linea sottile** chiara o scura lungo il bordo, solo pelle su pelle, meno la master | ha visto la banda del collo femminile che `seamDE` lasciava passare |
| `greyResiduePct` | grigio di fondo dentro la figura | invariato |

**Prova con difetti iniettati** (uomo media e molto pieno, donna media e molto piena):
- macchia giallo-verde: `offHuePct` sull'uomo da 3,0 a 8,0 (bocciata); **sulla donna da 0,4 a 2,8, sotto la soglia: non vista**;
- gradino di colore: sulla donna `seamDE` da 3,8 a 11,9 e `blotchPct` da 0 a 6; sull'uomo non distinguibile (era già bocciato);
- chiazza grigia: `greyResiduePct` da 0 a 0,22–0,25 in tutti i casi;
- linea chiara di 18 livelli: `seamLine` sale di 3–4 punti in tutti i casi.

**Limite [Certo]:** i controlli bocciano 22 immagini su 24 e a occhio le bocciature sono giuste sulla cucitura. Non sono ancora tarati su immagini buone: serve un lotto revisionato a mano per misurare i falsi positivi.

## 6. Alternativa a BiRefNet senza pesi di terzi

**`hybrid.key_alpha`: alfa per "chiave grigia" (codice nostro).**
- Il modello dipinge lo sfondo grigio piatto richiesto in ogni prompt.
- Lo sfondo reale (con deriva e bande) si stima per convoluzione normalizzata dei pixel vicini al grigio.
- L'alfa è la distanza da quello sfondo, con i buchi interni riempiti.
- Dove nulla è cambiato resta l'alfa della master.

**Prova sulle master su grigio, contro l'alfa vero [Certo]:**

| Metodo | IoU | Errore medio sui bordi |
|---|---|---|
| chiave grigia, uomo | 0,9984 | 0,075 |
| chiave grigia, donna | 0,997 | 0,095–0,098 |
| BiRefNet-lite (prova del 7/12, `AVATAR_LOCAL_GENERATION.md` §1) | 0,993–0,994 | 0,08–0,11 |

Anche con una deriva dello sfondo di ±8 livelli più rumore, il risultato non cambia.

**Sulle immagini generate [Certo]:**
- busti: accordo con BiRefNet 0,995–0,999 (donna), 0,957–0,986 (uomo);
- figure intere, primo giro: 0,43–0,62, perché il modello aveva dipinto uno sfondo non piatto;
- secondo giro: maschera limitata alla sagoma e alfa tagliata sulla guida; sfondo pulito a vista. Resta un alone chiaro accanto al collo del busto maschile.

**Limite [Certo, per costruzione]:** un capo **grigio medio** sul fondo grigio sarebbe ritagliato male. Per quei capi serve un fondo di altro colore, oppure un segmentatore.

**Segmentatori con licenza commerciale chiara** (verifica da fonti secondarie; le schede ufficiali non sono raggiungibili da qui):

| Modello | Codice e pesi | Dati di addestramento | Note | Affidabilità |
|---|---|---|---|---|
| MediaPipe Selfie Segmenter (Google) | Apache-2.0 | foto di persone consenzienti raccolte da Google | debole sui capelli fini | [Probabile] |
| SAM 2.1 (Meta) | Apache-2.0 | SA-V, CC BY 4.0 | maschere binarie, non alfa | [Probabile] |

I modelli forti sui capelli sono tutti addestrati su DIS5K o su dati Adobe non commerciali, quindi hanno la stessa zona grigia di BiRefNet:
- BiRefNet;
- BEN2;
- ISNet;
- InSPyReNet;
- ViTMatte.

MODNet e MatAnyone sono non commerciali.

**Raccomandazione:** chiave grigia come predefinita (già nella pipeline V3), MediaPipe come riserva. BiRefNet resta solo come confronto.

## 7. Kaggle e Colab: NON approvati

- Le pagine ufficiali (kaggle.com/terms, research.google.com/colaboratory) **non sono raggiungibili da questa sessione**: il proxy le blocca.
- La verifica sulle fonti ufficiali quindi **non è stata possibile**. Come richiesto, entrambi restano **non approvati**.
- Indizi da fonti secondarie [Probabile]:
  - **Kaggle:** i termini limitano l'uso dei servizi a scopi *"internal, personal, non-commercial"*. Sarebbe **escluso** per produrre asset di un'app commerciale.
  - **Colab gratuito:** non risulta una clausola esplicitamente non commerciale. Le FAQ però sfavoriscono la generazione di immagini sui runtime gratuiti, e le interfacce web tipo Stable Diffusion sono vietate senza unità a pagamento. Quindi **incerto**.
- **Strada senza dubbi di licenza:** una macchina propria, Mac o PC con GPU. La pipeline gira identica (`pilot_v3.py`); il percorso Mac (MPS) non è provato.

## 8. Ridurre ancora gli asset con la composizione modulare

**Cosa abilita il pilota [Certo]:** tutte le corporature MPFB2 hanno la stessa topologia. Ogni punto del corpo medio ha quindi il suo corrispondente esatto nelle altre corporature, e un capo generato su una corporatura si può deformare sulle altre (`hybrid.transfer_garment`, TPS sulle corrispondenze dei vertici).

**Prova sulla t-shirt, dalla media alle altre 7 corporature, nel busto [Certo]:**
- sovrapposizione della sagoma: uomo 0,947–0,989; donna 0,902–0,991;
- sovrapposizione del capo: uomo 0,905–0,952; donna 0,866–0,961.

**Limite che pesa più dei numeri [Certo]:** nel busto le corporature differiscono quasi solo al collo (§3). La prova quindi dimostra poco: trasferisce un capo tra immagini quasi uguali. Il trasferimento su figura intera, dove le corporature divergono davvero (pancia, fianchi), **non è ancora provato**.

**Stima, se il trasferimento regge anche su figura intera [ipotesi]:** le 5 ancore per capo del piano (`AVATAR_INCLUSIVE_PLAN.md` §2.8) scendono a 3 (magra, media, piena). Le altre corporature si derivano.

| Voce, per genere | Piano completo | Con 3 ancore | Differenza |
|---|---|---|---|
| Top (13 × ancore × 2 viste) | 130 | 78 | −52 |
| Pantaloni (9 × ancore) | 45 | 27 | −18 |
| Zaino e asciugamano (2 × ancore × 2) | 20 | 12 | −8 |
| **Totale per genere** | **317 / 307** | | **−78** |

Il catalogo completo scenderebbe da **≈ 625 a ≈ 470**. Il lancio ricco, da ≈ 366 a ≈ 300 (top 60 → 36 e pantaloni 25 → 15 per genere).

**Cosa conviene davvero [Probabile]:** con la generazione automatica, il costo vero non è il numero di immagini ma la **revisione umana**. Ogni immagine derivata va comunque guardata. Il guadagno reale è circa un terzo del tempo di macchina; sul tempo di revisione è minore.

**Prossima prova per confermarlo:** un capo su figura intera, medio → molto pieno, contro lo stesso capo generato direttamente. Costa due generazioni.
