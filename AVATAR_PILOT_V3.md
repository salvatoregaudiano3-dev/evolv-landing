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

<<SINTESI>>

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

<<RISULTATI>>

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

<<ALFA_GEN>>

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

<<MODULARE>>
