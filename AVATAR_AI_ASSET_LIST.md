# EVOLV — Asset avatar da generare con ChatGPT (fase 1)

_Collegato a `AVATAR_ASSET_MANIFEST.md` (regole generali) e `AVATAR_ENGINE.md` (motore). Riferimento visivo: mockup "evolv" con busto maschile semi-realistico, t-shirt nera, griglia "Stile capelli", figura intera piccola._

Obiettivo: sostituire progressivamente le parti disegnate in codice con **livelli raster illustrati** (PNG con trasparenza), mantenendo invariati configurazione JSON, catalogo, UI e salvataggio. I livelli procedurali restano come fallback finché un asset non è disponibile.

> **Studio V4 (dicembre 2026)**: catalogo, nomi dei file, priorità e conteggi validi sono in [`AVATAR_ASSET_PRODUCTION_LIST.md`](AVATAR_ASSET_PRODUCTION_LIST.md) e [`AVATAR_STUDIO_V4.md`](AVATAR_STUDIO_V4.md). Qui restano valide le specifiche comuni (§1), le ancore misurate (§2.0), la storia dei test (§8–14), QA e import (§15–18), figura intera (§19) e occhi chiusi (§20). I nomi dei volti di §2.2 e il riepilogo di §4 sono **storici**.

---

## 0. Cosa cambia rispetto al manifest (decisioni necessarie per le immagini AI)

| Manifest (illustratore) | Con ChatGPT | Perché |
|---|---|---|
| Naso, labbra, occhi e sopracciglia come livelli separati | **Volto completo come preset** (naso, labbra, occhi e sopracciglia inclusi) | Su un volto semi-realistico le parti incollate mostrano giunture di pelle e luce. Un modello generativo non produce pezzi che combaciano [Probabile] |
| Tele SVG 1000 × 2000 | **PNG 1024 × 1536** (verticale 2:3) | È un formato nativo dei generatori di immagini ChatGPT. Il motore mappa i pixel sulle sue coordinate |
| Un set per vista | **Due tele**: *Busto* (testa, capelli, barba, top, accessori viso) e *Corpo* (dal collo in giù) | In figura intera il volto sarebbe troppo piccolo (circa 180 px). La testa del busto viene scalata e innestata sul corpo all'ancora del collo, quindi capelli e barba si generano una volta sola |
| Pezzi isolati disegnati sulla tela | **Varianti dell'immagine master** (si modifica un solo elemento), poi estrazione automatica del livello per differenza | ChatGPT non allinea al pixel un oggetto isolato su un template. Modificando la master, posizione e luce restano quasi identiche [Probabile] |
| Tinte per pelle e capelli | Capelli: tinta solo nella famiglia scura, un render per gli altri colori. Pelle: **un render per tono** (nessuna tinta) | **Misurato** (dic. 2026, `scripts/avatar/tint_study.py`): sulla pelle anche un solo passo di tono resta sopra la soglia di percezione; sui capelli la tinta regge solo tra scuri. Dettagli: [AVATAR_ASSET_PRODUCTION_LIST.md](AVATAR_ASSET_PRODUCTION_LIST.md) §2 |
| Rotazione | **Esclusa** | Il "Rotazione 360°" del mockup richiederebbe viste coerenti a più angolazioni, che un generatore non garantisce. Non la simuliamo |

---

## 1. Specifiche comuni a tutte le immagini

| Voce | Valore |
|---|---|
| Dimensione | **1024 × 1536 px**, verticale, sempre identica (mai ritagliare o ridimensionare a mano) |
| Sfondo | **Trasparente** se ChatGPT lo offre. Altrimenti grigio neutro uniforme **#808080**, senza sfumature, ombre o pavimento (serve per scontornare anche i capelli scuri) |
| Formato di consegna | PNG originale scaricato da ChatGPT, non compresso, non convertito |
| Stile | "high-end semi-realistic digital painting", pelle con pori leggeri, nessun effetto cartoon, nessuna plastica lucida, nessun testo o logo |
| Luce (sempre la stessa) | Key light morbida e calda (~4300 K) dall'**alto a sinistra** (45° di lato, 35° sopra). Fill debole frontale da destra. Rim light fredda sottile dal retro destra. Contrasto medio-alto come il mockup |
| Camera | Frontale, altezza occhi (busto) o altezza petto (corpo), obiettivo equivalente 85 mm, **nessuna rotazione di testa o corpo**, nessuna inclinazione |
| Soggetto | Adulto 25–35 anni, persona **non esistente** (mai nomi di persone reali), espressione neutra e sicura, bocca chiusa |
| Proporzioni | Realistiche: circa 7,4 teste di altezza in figura intera, corporatura atletica |
| Abbigliamento | Capi tecnici sportivi neri **senza loghi**: il logo EVOLV lo applica il motore come livello vettoriale, perché i generatori deformano i loghi |

### Prompt di base (da incollare all'inizio di ogni nuova generazione)
```
High-end semi-realistic digital painting of a fictional adult, premium fitness app avatar style.
Strict front view, symmetrical, camera at eye level, 85mm lens, no head tilt, neutral confident expression, mouth closed.
Soft warm key light from upper left (45° side, 35° above), weak frontal fill from right, subtle cool rim light from back right.
Background: transparent (if not possible: perfectly flat uniform mid-grey #808080, no gradient, no floor, no shadow).
Portrait canvas 1024x1536. No text, no logos, no watermark, no props unless requested.
```

### Prompt di modifica (per tutte le varianti)
Carica la **master** corrispondente e scrivi:
```
Edit this image. Change ONLY the {ELEMENTO} to: {DESCRIZIONE}.
Keep everything else pixel-identical: same person, same face, same skin, same pose, same framing and scale,
same lighting, same background, same clothing, same image size 1024x1536. Do not zoom, crop, move or re-pose the subject.
```
Se il risultato sposta il soggetto di più di circa 10 px o cambia il volto, scartalo e rigenera. La pipeline riallinea automaticamente piccoli spostamenti (≤ 10 px, rotazione ≤ 1°).

---

## 2. Tela BUSTO (testa, capelli, barba, top, accessori viso)

Coordinate in pixel sulla tela 1024 × 1536 (origine in alto a sinistra).

### 2.0 Ancore MISURATE sulle master consegnate (fonte di verità da dicembre 2026)
Le due master (`Male_Adult_01`, `Female_Adult_01`) hanno il soggetto più in alto e più piccolo della specifica originale. **Non si rigenerano**: il motore è stato riallineato a queste misure (`src/avatar-engine/raster.ts`, `RASTER_MASTERS`). Tutte le varianti devono restare allineate a questi valori (tolleranza ±4 px).

| Ancora | Uomo (misurato) | Donna (misurato) |
|---|---|---|
| Asse del volto | x ≈ 522 | x ≈ 524 |
| Sommità (capelli) sull'asse | y = 203 | y = 158 |
| Pupille `eyeL` / `eyeR` | (434, 439) / (608, 437) | (442, 502) / (605, 494) |
| Bocca `mouth` | y ≈ 588 | y ≈ 678 |
| Mento `chin` | y ≈ 700 | y ≈ 788 |
| Orecchie `earL` / `earR` | ≈ (333, 535) / (710, 530) | ≈ (328, 565) / (722, 560) |
| `neck` (incisura giugulare) | ≈ (525, 930) | ≈ (525, 985) |
| Larghezza soggetto a y = 1000 | x 13–993 (spalle quasi al bordo) | x 54–980 |
| Altezza testa (sommità–mento) | ≈ 500 px | ≈ 630 px (con capelli raccolti alti) |

La tabella seguente è la **specifica originale**, mantenuta solo come storico: dove differisce, valgono i valori misurati qui sopra.

| Punto / ancora | Uomo | Donna | Uso nel motore |
|---|---|---|---|
| Asse centrale | x = 512 | x = 512 | simmetria |
| Spazio libero sopra la testa | y 120–300 | y 120–300 | volume capelli, chignon |
| Sommità cranio (senza capelli) | y = 300 | y = 310 | `crown` |
| Linea occhi (centro pupille) | y = 560, x = 434 / 590 | y = 565, x = 440 / 584 | `eyeL`, `eyeR` (blink, colore iride) |
| Punta del naso | y = 680 | y = 680 | — |
| Linea della bocca | y = 745 | y = 742 | `mouth` |
| Mento | y = 840 | y = 830 | `chin` |
| Larghezza zigomi | ≈ 330 px | ≈ 300 px | — |
| Orecchie (centro) | x = 335 / 689, y = 630 | x = 350 / 674, y = 630 | `earL`, `earR` (orecchini, cuffie) |
| Base del collo (incisura giugulare) | (512, 1010) | (512, 1000) | **`neck`: innesto sul corpo** |
| Larghezza spalle (deltoidi) | x 110–914 | x 170–854 | — |
| Taglio inferiore | metà petto, y = 1536 | idem | — |

Altezza testa (sommità–mento): circa 540 px uomo, circa 520 px donna.

### 2.1 Master busto (da generare per prime)
| File | Prompt specifico (dopo il prompt di base) |
|---|---|
| `m_bust_master.png` | `Head and shoulders, crop at mid-chest. Athletic man, medium warm olive skin, oval face, defined jaw, clean-shaven, very short buzz-cut dark brown hair (almost shaved), wearing a plain fitted black crew-neck performance t-shirt. Head top at 20% of image height, chin at 55%, shoulders filling 80% of width.` |
| `f_bust_master.png` | `Head and shoulders, crop at mid-chest. Athletic woman, medium warm skin, oval face, natural makeup, dark brown hair pulled back tightly into a hidden low bun (no loose strands, hairline fully visible), small ears visible, wearing a plain fitted black crew-neck performance t-shirt. Head top at 20% of image height, chin at 54%.` |

La master è anche l'opzione predefinita. Nota: le master consegnate mostrano `crop` + `stubble` (uomo) e `ponytail` (donna), non "buzz / senza barba" come chiedeva il prompt: vale `masters.json` `depicts`.

### 2.2 Volti (preset completi: forma, naso, labbra, occhi, sopracciglia)
Si generano **modificando la master** con la parola "face". Va aggiunto: `keep the same hair, ears position, neck and t-shirt`.

| File | {ELEMENTO} = face → {DESCRIZIONE} | Livello | Note di compatibilità |
|---|---|---|---|
| `m_bust_face_square.png` | `a square face with strong wide jaw, straight nose, medium lips, straight thick brows, slightly deep-set eyes` | `head` | Mento e collo devono restare dove sono nella master (uomo y ≈ 700 / 930, donna y ≈ 788 / 985), ±4 px |
| `m_bust_face_angular.png` | `an angular face with high cheekbones, narrow chin, slightly aquiline nose, thinner lips, arched brows` | `head` | idem |
| `f_bust_face_heart.png` | `a heart-shaped face, soft cheekbones, small straight nose, full lips, soft arched brows` | `head` | idem |
| `f_bust_face_round.png` | `a round soft face, button nose, full lips, rounded brows, slightly larger eyes` | `head` | idem |

Il volto della master vale come terza opzione ("ovale"). **Il colore degli occhi** non si genera: il motore ricolora l'iride usando le ancore `eyeL/eyeR` [ipotesi, da confermare da V4-B; non ancora implementato].

**V4**: la tabella sopra è storica. I volti si producono come **preset** `face-presets.ts` (p01 = master, p02–p08) con nome `{g}_{vista}_face_{preset}~{tono}` (es. `m_bust_face_p02~warm`), uno per tono di pelle: vedi AVATAR_ASSET_PRODUCTION_LIST.md §5–7.

### 2.3 Capelli (uomo): dalla master, {ELEMENTO} = hair
| File | {DESCRIZIONE} | Livelli estratti | Compatibilità |
|---|---|---|---|
| `m_bust_hair_textured.png` | `thick dark brown textured wavy hair, medium length on top swept up and back, shorter sides (like the reference)` | `hairFront` | Non deve coprire le sopracciglia; orecchie visibili |
| `m_bust_hair_curly.png` | `dense dark brown tight curls, medium height on top, tapered sides` | `hairFront` | Volume entro y ≥ 150 |
| `m_bust_hair_slick.png` | `dark brown hair slicked straight back with a clean natural shine` | `hairFront` | — |
| `m_bust_hair_fade.png` | `short dark brown crop with a skin fade on the sides, short textured fringe` | `hairFront` | — |
| `m_bust_hair_long.png` | `shoulder-length dark brown hair tucked behind the ears` | `hairFront` + `hairBack` | Le ciocche dietro il collo diventano `hairBack`; non coprire la t-shirt sotto y = 1150 |

### 2.4 Capelli (donna): dalla master, {ELEMENTO} = hair
| File | {DESCRIZIONE} | Livelli | Compatibilità |
|---|---|---|---|
| `f_bust_hair_long.png` | `long straight dark brown hair with a middle part falling over the front of both shoulders` | `hairFront` + `hairBack` | Copre le spalle: `hides: chain` se lunga davanti |
| `f_bust_hair_ponytail.png` | `sleek high ponytail, dark brown, smooth hairline, ponytail visible behind the right side of the neck` | `hairFront` + `hairBack` | — |
| `f_bust_hair_bob.png` | `chin-length dark brown bob with soft side part` | `hairFront` | Non oltre y = 900 |
| `f_bust_hair_curly.png` | `voluminous dark brown natural curls, shoulder length` | `hairFront` + `hairBack` | Volume entro x 150–874 |
| `f_bust_hair_bun.png` | `neat high top bun, dark brown, a few soft face-framing strands` | `hairFront` | Il chignon entro y ≥ 130 |

**Colore capelli:** tutti in castano scuro. Il motore ricolora verso nero, espresso, castano, castano chiaro e rame. Per **biondo e grigio**, in fase 2 servono varianti dedicate dei 2–3 tagli più usati (stesso prompt, "honey blonde" / "silver grey").

### 2.5 Barba (solo uomo): dalla master, {ELEMENTO} = facial hair
| File | {DESCRIZIONE} | Livello | Compatibilità |
|---|---|---|---|
| `m_bust_beard_stubble.png` | `light 3-day stubble, dark brown, following the jawline` | `beard` | Linea della mascella invariata |
| `m_bust_beard_short.png` | `short boxed beard, neatly trimmed, dark brown, with moustache` | `beard` | Labbra visibili |
| `m_bust_beard_full.png` | `full beard 2 cm long, groomed, dark brown, with moustache` | `beard` | Non oltre y = 930 |

La barba segue il colore dei capelli (stessa ricolorazione).

### 2.6 Top (busto): dalla master, {ELEMENTO} = t-shirt
Per uomo **e** donna (`m_bust_top_*`, `f_bust_top_*`):

| Suffisso | {DESCRIZIONE} | Livello | Compatibilità |
|---|---|---|---|
| *(master)* `tee` | t-shirt nera girocollo | `top` | — |
| `hoodie` | `black technical zip hoodie, zipper half open, hood resting behind the neck, no logos` | `top` | Nasconde `chain`. Il cappuccio dietro il collo resta in `top` |
| `tank` | `black athletic tank top with wide straps, no logos` | `top` | Mostra spalle e braccia: la pelle esposta viene inclusa nel livello |
| `longsleeve` | `black fitted long-sleeve base layer with crew neck, no logos` | `top` | — |

### 2.7 Accessori viso e collo: dalla master, {ELEMENTO} = indicato
| File | {ELEMENTO} → {DESCRIZIONE} | Livello | Ancora | Compatibilità |
|---|---|---|---|---|
| `m_bust_acc_glasses.png`, `f_…` | `eyewear` → `thin black rectangular optical glasses` | `headAcc` | `eyeL/eyeR` | Sopra `hairFront` solo se la frangia non copre la montatura |
| `m_bust_acc_chain.png`, `f_…` | `neck` → `thin silver chain necklace visible at the collar` | `bodyAcc` | `neck` | Nascosta da `hoodie` e dai capelli lunghi davanti |
| `m_bust_acc_headphones.png`, `f_…` | `head` → `matte black over-ear wireless headphones worn on the head` | `headAcc` | `earL/earR` | Incompatibili con `bun` e `ponytail` alto (il motore le nasconde) |
| `f_bust_acc_earrings.png` | `ears` → `small gold stud earrings` | `headAcc` | `earL/earR` | Visibili solo con i capelli dietro le orecchie |

---

## 3. Tela CORPO (dal collo in giù)

> **Superato da §19** (vista `full` con la testa propria, tela 1024 × 2048): la tela corpo con testa innestata non è implementata. Le ancore sotto restano solo come riferimento di posa; la lista aggiornata è in [AVATAR_ASSET_PRODUCTION_LIST.md](AVATAR_ASSET_PRODUCTION_LIST.md) §5–6.

La testa si genera comunque (serve a dare proporzioni corrette), ma **viene scartata**. Il motore innesta la testa del busto scalata a circa **1/3** all'ancora `neck`.

| Punto / ancora | Uomo | Donna |
|---|---|---|
| Asse centrale | x = 512 | x = 512 |
| Sommità testa | y = 150 | y = 165 |
| Mento | y = 330 | y = 340 |
| **`neck`** (incisura giugulare) | (512, 385) | (512, 390) |
| Linea spalle | y = 420, x 332–692 | y = 425, x 357–667 |
| Vita | y ≈ 760 | y ≈ 750 |
| Polsi (`wristL/wristR`) | (318, 900) / (706, 900) | (338, 890) / (686, 890) |
| Pianta dei piedi (`ground`) | y = 1470, piedi centrati a x 455 / 569 | y = 1470, x 465 / 559 |

**Posa obbligatoria:** in piedi, peso bilanciato, piedi alla larghezza delle anche, punte leggermente aperte. **Braccia rilassate lungo i fianchi, staccate dal busto di circa 15 px, mani aperte e rilassate accanto alle cosce** (niente mani in tasca come nel mockup: serve per maniche, orologio e cambio pantaloni).

### 3.1 Master corpo
| File | Prompt specifico |
|---|---|
| `m_body_master.png` | `Full body, standing, strict front view, arms relaxed at the sides with a small gap from the torso, open relaxed hands next to the thighs, feet hip-width apart. Athletic man, medium warm olive skin, very short dark hair, black fitted crew-neck performance t-shirt, black tapered joggers with cuffs, white minimalist running shoes. Head top at 10% of image height, soles at 96%. No logos.` |
| `f_body_master.png` | `Full body, standing, strict front view, arms relaxed at the sides with a small gap from the torso, open relaxed hands next to the thighs, feet hip-width apart. Athletic woman, medium warm skin, hair tied back, black fitted athletic tank top, black high-waist leggings, white minimalist running shoes. Head top at 11% of image height, soles at 96%. No logos.` |

### 3.2 Varianti corpo: dalla master, {ELEMENTO} = indicato
| File | {ELEMENTO} → {DESCRIZIONE} | Livello | Compatibilità |
|---|---|---|---|
| `m_body_top_hoodie.png`, `f_…` | `top` → `black technical zip hoodie, no logos` | `top` (+ maniche in `arms`) | Copre il polso: `watch` nascosto |
| `m_body_top_tank.png` | `top` → `black athletic tank top` | `top` | — |
| `f_body_top_tee.png` | `top` → `black fitted crew-neck performance t-shirt` | `top` | — |
| `m_body_top_longsleeve.png`, `f_…` | `top` → `black fitted long-sleeve base layer` | `top` | Nasconde `watch` |
| `m_body_bottom_shorts.png`, `f_…` | `trousers` → `black training shorts, mid-thigh length` | `bottom` + `legs` (pelle) | — |
| `f_body_bottom_joggers.png` | `leggings` → `black tapered joggers with cuffs` | `bottom` | — |
| `m_body_shoes_black.png`, `f_…` | `shoes` → `black minimalist running shoes with white sole` | `shoes` | — |
| `m_body_acc_watch.png`, `f_…` | `left wrist` → `black smart sport watch on the left wrist` | `bodyAcc` | Ancora `wristL`; nascosto da maniche lunghe |

Le **corporature** (slim, muscular, solid) richiedono master corpo dedicate e tutte le varianti dei capi per ciascuna: le rimandiamo alla fase 2. Nella fase 1 il motore mostra le corporature illustrate solo per "athletic" e usa le altre in versione procedurale.

---

## 4. Riepilogo fase 1

_Storico (piano iniziale da 46 immagini). Conteggi e priorità correnti: AVATAR_ASSET_PRODUCTION_LIST.md §8._

| Gruppo | Uomo | Donna | Totale |
|---|---|---|---|
| Master (busto + corpo) | 2 | 2 | 4 |
| Volti aggiuntivi | 2 | 2 | 4 |
| Capelli | 5 | 5 | 10 |
| Barbe | 3 | — | 3 |
| Top busto | 3 | 3 | 6 |
| Accessori busto | 3 | 4 | 7 |
| Varianti corpo | 6 | 6 | 12 |
| **Totale immagini** | **24** | **22** | **46** |

Ordine consigliato:
1. Le 2 master busto: verifica qualità e coerenza prima di tutto il resto.
2. Capelli e barbe.
3. Volti.
4. Top.
5. Master corpo e varianti.
6. Accessori.

I piani gratuiti di ChatGPT hanno limiti giornalieri sulle immagini [ipotesi: il limite cambia nel tempo], quindi conviene procedere a blocchi.

## 5. Consegna
- Nomina i file esattamente come nelle tabelle e consegnali in blocchi, allegandoli nella chat, senza ritagli né modifiche.
- Con ogni blocco basta indicare quali scarti hai già rifatto. Il resto lo controllo io: allineamento rispetto alla master, estrazione del livello per differenza, scontorno, verifica di ancore e giunture.

## 6. Cosa farà il motore all'arrivo dei primi asset (lavoro mio, non tuo)
1. Nuovo tipo di livello `image` nel modello di disegno (`<image>` SVG sul web, `Image` Skia in nativo) con trasformazione pixel → unità motore. La composizione, l'ordine dei livelli e il JSON restano invariati.
2. Uno script locale di importazione:
   - registrazione rispetto alla master;
   - maschera di differenza sfumata;
   - ritaglio della regione;
   - export in WebP con alpha, a 1× e 2×;
   - generazione di `meta.json` con le ancore.
3. Ricolorazione di capelli, barba e iride tramite maschera di luminanza.
4. Fallback automatico al livello procedurale per ogni opzione ancora senza asset, così il configuratore resta sempre completo.

## 7. Rischi da conoscere
- **Coerenza**: anche in modalità modifica, ChatGPT può cambiare leggermente il volto o la luce. Le varianti con volto diverso dalla master vanno rigenerate, altrimenti i livelli non combaciano.
- **Giunture testa e corpo**: l'innesto al collo è invisibile in figura intera piccola [Probabile]; in una vista intermedia (mezzo busto) potrebbe notarsi e andrà verificato sul campo.
- **Carnagione**: nella fase 1 c'è un solo tono illustrato. Gli altri toni restano procedurali o con una ricolorazione limitata, finché non generiamo master per 3 gruppi di carnagione (fase 2).
- **Diritti**: secondo i termini OpenAI l'output generato è utilizzabile anche commercialmente [Probabile: da ricontrollare prima del lancio]. Non bisogna mai chiedere somiglianze con persone reali né marchi di terzi.

## 8. Verifica delle prime due master e correzioni prima delle altre 44 immagini

Esito della verifica (dicembre 2026):

| Voce | Esito |
|---|---|
| Risoluzione | 1024 × 1536 RGBA, corretta |
| Trasparenza | Reale: sfondo alpha 0, soggetto alpha 253–254 (il motore normalizza a 255). Bordi dei capelli puliti. L'alone scuro visibile in chat è colore RGB sotto pixel trasparenti, azzerato in esportazione |
| Proporzioni | Soggetti più in alto e più piccoli della specifica; il motore è riallineato (§2.0) |
| Luce | Frontale morbida, quasi simmetrica, leggermente calda; **non** chiave da in alto a sinistra come da specifica. Accettabile: le varianti nascono come modifica della master e la ereditano |
| Stile | Fotorealistico, coerente con il mockup |
| Integrazione | Master visibili nel configuratore (modalità "Illustrated", busto e volto); WebP circa 75–80 KB ciascuna |

Correzioni e regole da applicare **prima** di generare le altre 44 immagini:
1. **Generare prima UNA variante di prova** (consigliata: `m_bust_hair_slick.png`) e farmela verificare. Il rischio principale è che la modifica di ChatGPT ridisegni anche il volto o sposti il soggetto di qualche pixel: in quel caso il livello estratto per differenza non combacia e la variante va rifatta.
2. Ogni variante deve mantenere **inquadratura, dimensione, posizione e luce identiche** alla master: ancore §2.0, tolleranza ±4 px. Aggiungere al prompt di modifica: `Do not move, resize, re-light or redraw anything else. The face, ears, neck, skin and background must stay pixel-identical.`
3. **Blink:** servono 2 immagini in più, una per master con gli occhi chiusi (`m_bust_eyes_closed.png`, `f_bust_eyes_closed.png`, {ELEMENTO} = eyelids, "both eyes gently closed, relaxed"). Senza queste immagini la modalità illustrata anima solo il respiro.
4. **Uomo:** la testa è leggermente inclinata all'indietro (mento alzato). Va bene, ma i preset volto devono mantenere la stessa inclinazione. Non chiedere "straighten the head".
5. **Donna:** ha qualche ciocca libera sulle tempie. Le acconciature nuove devono sostituirle, non aggiungersi.
6. **Spalle al bordo** (uomo a 13 px dal margine): felpa e cappuccio verranno tagliati ai lati. È accettabile perché il taglio è uniforme; non chiedere spalle più larghe.
7. **Top predefinito donna:** la master indossa una t-shirt, mentre il default del configuratore femminile è la canotta. Generare `f_bust_top_tank.png` tra le prime varianti.
8. **Carnagione:** ricolorare la pelle fotorealistica con una tinta darebbe un risultato finto [Probabile]. Ogni carnagione richiede una nuova master modificata, con il rischio che cambi anche il volto. Per la fase 1 consiglio di restare su 1 carnagione per genere e di valutare dopo la variante di prova.
9. **Colore occhi:** non generare varianti. Il ricolore dell'iride sulle ancore `eyeL`/`eyeR` è fattibile [Probabile], ma non è ancora implementato.
10. **Rischio combinazioni** [ipotesi]: capelli lunghi estratti sulla t-shirt, sovrapposti alla felpa con cappuccio, possono mostrare artefatti ai bordi. Da verificare con le prime coppie reali.
11. Consegnare sempre PNG con trasparenza reale, stesso canvas 1024 × 1536, nomi file come in §4.

## 9. Test della prima variante (`m_bust_hair_slick.png`, dicembre 2026)

| Verifica | Esito |
|---|---|
| Allineamento del volto | **Non rispettato**: ChatGPT ha ridisegnato tutto il volto (sopracciglia, mascella, labbra diverse), lo ha ingrandito di circa 1,12× e alzato di circa 45 px (pupille a y ≈ 392 contro 439). La differenza semplice con la master seleziona il 58% del volto: inutilizzabile così com'è |
| Corpo e t-shirt | Quasi identici (differenza media 2,6/255), spalle leggermente più larghe |
| Trasparenza | Reale, come per le master |
| Recupero | `scripts/avatar/extract_layer.py`: allinea la variante sulla master (scala 0,891, residuo sul volto 11,6), poi tiene solo i capelli sopra le sopracciglia, scendendo fino alle orecchie ai lati con una sfumatura. Il volto della master resta intatto |
| Giunture | Nessuno spigolo visibile su fondo scuro e chiaro dopo la correzione delle tempie. Sotto la nuova acconciatura resta il taglio corto della master, che sui lati appare come una sfumatura |
| Motore | Livello `hairFront` registrato in `RASTER_PARTS`, cambio in tempo reale con precaricamento (misurato da click a frame dipinto: 19–32 ms a CPU 1×, 44–68 ms a CPU 4×, Chromium headless) |

Conseguenze per le prossime immagini:
- **Capelli e copricapi:** procedere. Lo script compensa la deriva del volto, perché si tiene solo la parte sopra le sopracciglia. Ogni acconciatura deve **coprire** il taglio della master (crop): acconciature più corte o una rasatura totale non si possono ottenere per sovrapposizione.
- **Colore capelli:** ogni immagine ha un colore fisso. In modalità illustrata i colori diversi da quello dell'immagine vengono segnalati come non illustrati.
- **Barba e volti** [Probabile]: qui la deriva è un problema. Una barba presa da un volto ridisegnato non combacia con la mascella della master. Prima di generarle tutte, fare **una** barba di prova (`m_bust_beard_short.png`). Nel prompt aggiungere: `Use the selection/brush tool on the lower face only; keep the jaw contour unchanged`.
- **Top** [ipotesi]: il busto cambia poco, ma l'allineamento andrà fatto su collo e spalle, non sul volto. Serve una variante di prova (`m_bust_top_hoodie.png`).
- **Consiglio pratico:** nell'app ChatGPT usare lo strumento di **selezione** dell'immagine, evidenziando solo i capelli, invece di una modifica a prompt dell'intera immagine. Riduce la deriva del volto [Probabile].

## 10. Test della barba (`m_bust_beard_short.png`, dicembre 2026)

| Verifica | Esito |
|---|---|
| Allineamento | Come per i capelli: volto ridisegnato, scala 0,90 e spostamento di circa 45 px, più un'acconciatura diversa (ignorata). Residuo sul volto dopo la registrazione: 13,3 |
| Mascella | Il mento della variante finiva più in alto e la mascella destra era più stretta. Lo script ora adatta la parte sotto la bocca a quella della master (×1,04 orizzontale, ×1,14 verticale, perno sulla bocca) |
| Carnagione | Pelle della variante più chiara (circa 8%) e illuminata diversamente sui due lati. Correzione del tono per lato, misurata sulle guance senza barba |
| Estrazione | Solo i pixel che la variante rende più scuri della pelle della master, sulla parte bassa del volto. Esclusi orecchie, labbra (riconosciute per colore rispetto alla pelle intorno, solo vicino alla bocca) e tutto ciò che sta fuori dalla sagoma della master. Volto, labbra, mascella e pelle restano quelli della master |
| Combinazioni | Crop + stubble (master), crop + barba corta, slick + stubble, slick + barba corta: tutte senza giunture visibili su fondo scuro e chiaro |
| Tempo reale | Cambio barba → frame dipinto: 22–26 ms a CPU 1×, 50–70 ms a CPU 4× (Chromium headless, non iPhone) |

Limiti noti:
- La barba "Clean" (rasata) **non** si può ottenere: la master ha già un velo di barba e un livello può solo aggiungere. Servirebbe una master rasata.
- Ai bordi della mascella resta la luce di contorno della master (1–3 px). Non è una giunta, ma su fondo chiaro si nota a forte ingrandimento.
- Ogni nuova barba va controllata a vista. Lo script dà un residuo numerico, ma un'acconciatura molto diversa o un volto girato possono richiedere parametri diversi.

Per le prossime barbe (moustache, goatee, full):
- stesso prompt di questa;
- un'acconciatura diversa è tollerata;
- tenere testa e inquadratura frontali e uguali;
- niente barbe lunghe che coprono il collo oltre circa 40 px sotto il mento: la regione di estrazione si ferma lì.

## 11. Test dell'abbigliamento (`m_bust_top_hoodie.png`, dicembre 2026)

| Verifica | Esito |
|---|---|
| Allineamento | Il corpo resta quasi fermo; la testa è di nuovo ridisegnata (capelli, barba e volto della variante ignorati). Allineamento sul collo, cioè sulla sagoma della pelle tra mento e colletto: scala 1,00, spostamento (+2, +22) px, sovrapposizione del collo 0,97 |
| Estrazione | Solo il tessuto della variante: niente pelle e niente testa. Protetti la pelle della master (collo, scollo, braccia) e testa e barba fino a sotto il mento. La t-shirt della master **non** è protetta: la felpa la sostituisce |
| Cappuccio | Sale ai lati del collo fino a y ≈ 700, dove la master ha lo sfondo. Appare dietro il collo e non copre né mascella né barba. Su fondo chiaro resta un sottile spazio tra collo e cappuccio sul lato destro (sul palco scuro si legge come ombra) |
| Giunture | La prima versione mostrava strisce chiare sulle spalle (le luci della t-shirt della master trasparivano). Corretto limitando la protezione alla sola pelle |
| Illuminazione | Frontale, coerente con la master: la felpa nasce dalla stessa luce |
| Combinazioni | Tutte le 8 (crop/slick × stubble/barba corta × t-shirt/felpa) composte nell'ordine base → top → barba → capelli, senza sovrapposizioni errate |
| Tempo reale | Cambio capo → frame dipinto: 19–30 ms a CPU 1×, 43–61 ms a CPU 4× (Chromium headless, non iPhone) |

Per i prossimi capi (canotta, maniche lunghe):
- stesso prompt;
- tenere il collo scoperto e frontale;
- **la canotta lascia scoperte spalle e braccia, che nella master sono coperte dalla t-shirt** [Probabile]. Con lo stesso metodo resterebbe visibile la t-shirt della master. Per la canotta serve estrarre anche la pelle della variante sulle spalle: estensione dello script da verificare con l'immagine reale.

## 12. Test della canotta (`m_bust_top_tank.png`, dicembre 2026)

| Verifica | Esito |
|---|---|
| Collo e spalle | Allineamento sul collo: scala 0,97, spostamento (−4, +40) px, sovrapposizione del collo 0,88. È più bassa che per la felpa (0,97) perché la variante ha un collo più largo. Le spalle della variante sono più larghe della t-shirt della master a ogni altezza |
| Sostituzione della t-shirt | Un livello può solo aggiungere pixel, quindi senza intervento la t-shirt della master traspariva ai bordi delle braccia. Ora la pipeline esporta anche una **base ridotta** (`bust_base_tank.webp`: la master senza t-shirt, solo testa e collo), che il motore usa al posto della base quando è attiva la canotta (`RasterPart.base`). Nessun costo a runtime: niente maschere SVG |
| Carnagione | La pelle scoperta (spalle, braccia, petto) viene dalla variante, con il tono corretto separatamente per lato sul collo della master (guadagno circa 0,91 a sinistra e 0,99 a destra). Nessuno stacco visibile tra il collo della master e il petto della variante |
| Giunture | Linea di giunzione sul collo a y ≈ 870, sfumata su 36 px. La base resta opaca sotto la sfumatura: la prima versione lasciava trasparire lo sfondo. La canotta scivola 2 px sotto il bordo del collo, così non si vede il contorno semitrasparente della master. I bordi del corpo vengono replicati prima dello spostamento, così non si apre una striscia vuota sul lato |
| Volto | Volto, capelli e barba della variante sono ignorati: testa e collo sopra la giunzione restano quelli della master |
| Combinazioni | 12 (2 acconciature × 2 barbe × 3 capi), composte nell'ordine corretto e con la base giusta |
| Limite | Il collo della master è più sottile del trapezio della variante: l'effetto è un fisico un po' più massiccio con la canotta. È coerente con l'immagine generata, ma non identico alla master |

## 13. Pipeline riutilizzabile (uomo e donna)

| File | Ruolo |
|---|---|
| `art/avatar/masters/{m,f}_bust_master.webp` | Master originali, WebP lossless (pixel visibili identici al PNG) |
| `art/avatar/variants/*.webp` | Varianti ChatGPT originali, lossless |
| `art/avatar/inbox/` | Cartella di consegna per l'import in blocco (§17). Contenuto ignorato da git |
| `art/avatar/layers/{m,f}/*.webp` | **Sorgenti a tela intera** dei livelli estratti (non ritagliati), versionati: l'estrazione scrive qui. QA e miniature leggono questi file |
| `public/avatar/raster/{m,f}/…` | File pubblicati, tutti generati: master a tela intera, **parti e basi ridotte ritagliate** al loro riquadro (`box` nel manifest), copie `md/` (× 0,75), miniature `thumb/`. Non si modificano a mano |
| `scripts/avatar/masters.json` | Per genere: `depicts` (il look delle master) e `views` (una master per inquadratura: `bust` obbligatoria, `full` facoltativa, §19) con file, tela e ancore. Finisce nel manifest (`RASTER_MASTERS`): le ancore non sono più scritte a mano nel TypeScript |
| `scripts/avatar/views.py` | Schema di `masters.json` (viste, ancore obbligatorie, ordine verticale, tela multipla di 4) |
| `scripts/avatar/parts.json` | Una riga per parte: genere, tipo (`hair`, `beard`, `top`, `top-reveal`, `eyes-closed`), variante, output. Opzionali `view` (predefinito `bust`), `baseOut`, `hairLum` (soglia per i capelli chiari), `opts` (vedi §14) e `when` (solo `eyes-closed`, §20) |
| `scripts/avatar/import_batch.py` | Import in blocco dalla inbox (§17) |
| `scripts/avatar/catalog_ids.ts` | Stampa gli id del catalogo accettati dal motore (via `sanitize`), per genere e slot: l'import li usa per validare i nomi |
| `scripts/avatar/build_parts.py` | Ricostruisce basi, livelli, ritagli, copie `md/`, miniature 288 × 288, QA, il manifest `src/avatar-engine/raster-manifest.ts` e `reports/QA_REPORT.md` (circa 7 minuti per le 5 parti attuali; `--post` salta l'estrazione: 1–2 minuti su questo container; `--variants A,B` estrae solo quelle; `--strict` esce con 1 se una parte è `needs-fix`) |
| `scripts/avatar/qa.py` + `qa_thresholds.json` | Controlli geometrici di accettazione (§15) |
| `scripts/avatar/reports/` | Report di estrazione e di QA per parte (`{m,f}_*.json`), versionati; `QA_REPORT.md` consolidato (§18); `last_import.json` dell'ultimo lotto |
| `scripts/avatar/extract_layer.py` | Estrazione per singola parte, `--gender m\|f`, `--view bust\|full` |
| `scripts/avatar/tests/test_pipeline.py` | Test Python con fixture sintetiche in cartelle temporanee: `python3 -I -m unittest discover -s scripts/avatar/tests -v` (circa 4 minuti) |

Per aggiungere un asset (uomo o donna): metterlo in `art/avatar/inbox/` con il nome giusto ed eseguire `python3 -I scripts/avatar/import_batch.py` (§17). Il TypeScript non si tocca: il manifest viene rigenerato. A mano resta possibile: variante in `art/avatar/variants/`, una riga in `parts.json`, `build_parts.py --only …`, poi lettura della riga `QA` (§15) e test.

[Probabile] Le ancore femminili sono già nel manifest. Le soglie, però, sono tarate solo su asset maschili. Per capelli chiari, raccolti alti o lunghi sulle spalle servirà una verifica sulla prima variante reale:
- `hairLum` va regolato per i capelli chiari;
- i capelli lunghi che coprono le spalle sono una parte `hairBack`/`hairFront` non ancora gestita.

## 14. Prima parte femminile: top sportivo (`f_bust_top_tank.png`, dicembre 2026)

Stessa pipeline `top-reveal` della canotta maschile. Acconciatura, volto e orecchini della variante sono ignorati: testa e collo sopra la giunzione vengono dalla master.

| Verifica | Esito |
|---|---|
| Proporzioni | La variante non è inquadrata come la master: soggetto più grande, collo più corto, spalle più alte. Con i limiti di ricerca tarati sull'uomo (scala 0,98–1,02, spostamento ±40 px) l'allineamento si fermava al bordo (spostamento +44 px, sovrapposizione del collo 0,83) e restavano due rigonfiamenti ai lati del collo. Con `opts` per parte (`neckScale` 0,96–1,08, `neckDy` 80): scala 1,09, spostamento (−10, +72) px, sovrapposizione 0,91. **Correzione (consolidamento):** il "busto circa il 9 % più largo" scritto qui era dedotto dalla scala di registrazione, non misurato. Misurato con `qa.py` sulle silhouette: linea delle spalle al massimo 14 px più bassa e 4 px più alta della master, braccia entro 36 px (0,22 della distanza interoculare) |
| Ancore del collo | Le ancore femminili di `masters.json` funzionano senza modifiche; cambia solo il raggio di ricerca |
| Carnagione | Correzione per lato sul collo della master: guadagno circa 0,91 a sinistra e 0,99 a destra |
| Giunture | Giunzione a y = 925, sfumata su 36 px. La linea orizzontale che si vede alla base del collo è la clavicola **disegnata così nella variante** (verificato sull'immagine allineata, prima di ogni maschera): la pipeline non la crea e non la ritocca |
| Ciocche sciolte | La variante ha ciocche che scendono sulle spalle: ora vengono scartate (si tiene solo il corpo connesso al petto, dopo un'apertura che taglia i fili sottili) |
| Base ridotta | Correzioni nate qui e valide anche per l'uomo: il collo è preso come tratto continuo dal centro (prima un riflesso della t-shirt a sinistra lasciava un trattino grigio) e include il bordo antialias della master senza il colletto (prima restava un contorno frastagliato) |
| Uomo, dopo le modifiche | Canotta maschile rigenerata: stessa registrazione (scala 0,97, IoU 0,88), differenze solo sul bordo del collo, più pulito. Capelli, barba e felpa non cambiano |

Opzioni per parte (`opts` in `parts.json`, `--opts` in `extract_layer.py`):
- `neckDy`: raggio di ricerca verticale sul collo (predefinito 40 px);
- `neckScale`: intervallo di scala (predefinito 0,98–1,02);
- `seam` / `band`: altezza della giunzione sopra l'ancora del collo e larghezza della sfumatura (predefinito 60 / 36);
- `neckEdge`: sfumatura dei lati del collo verso un collo più largo. Provata qui, peggiorava (doppio contorno): non usata.

Indicazione per le prossime varianti femminili [Probabile]: chiedere a ChatGPT la **stessa inquadratura della master** (testa alla stessa altezza, spalle allo stesso livello). Con lo stesso scarto di oggi la pipeline si adatta, ma il busto cambia corporatura a ogni capo.

## 15. Controlli geometrici di accettazione (QA)

`scripts/avatar/qa.py` confronta la master con il risultato composto (base o base ridotta + livello) sulla stessa tela. Le misure geometriche sono in unità di **io**, la distanza interoculare della master (174 px uomo, 163 px donna): una soglia vale per entrambi i generi e per qualunque risoluzione. Soglie in `scripts/avatar/qa_thresholds.json`, ognuna con il suo perché (`_why`).

| Misura | Tipi | Cosa controlla | Soglia |
|---|---|---|---|
| `faceChange` | tutti | variazione media RGB su occhi, naso e bocca (il volto resta quello della master) | ≤ 4 |
| `faceDiff` | capelli, barba | residuo di registrazione del volto (dal report di estrazione) | ≤ 22 |
| `headChange` | capi | variazione di testa e collo sopra il capo | ≤ 4 |
| `scaleDev` | capi | \|scala di registrazione − 1\| (variante inquadrata diversamente dalla master) | ≤ 0,10 |
| `neckBump` | capi | rientro del contorno collo → spalle (un collo più largo incollato accanto a quello della master) | ≤ 0,06 io |
| `shoulderUp` / `shoulderDown` | capi | spostamento del contorno superiore nelle colonne a 2,0–2,6 io dal centro | `top` ≤ 0,35 / 0,10; `top-reveal` ≤ 0,15 / 0,15 |
| `armShift` | capi | stesso spostamento oltre 2,6 io (braccia tagliate dal bordo) | ≤ 0,30 io |
| `straightEdge` | `top-reveal` | segmento orizzontale dritto più lungo di luminanza dentro la pelle tra collo e petto (giunzione visibile o linea ridisegnata) | ≤ 0,70 io |

Perché `shoulderUp` è più largo per `top`: un capo sopra la t-shirt lascia sotto il corpo della master e aggiunge solo volume di tessuto (cappuccio della felpa: 0,29). Un `top-reveal` sostituisce il corpo: lì ogni spostamento è corporatura diversa.

Il controllo **non deforma** le parti per farle passare: misura e segnala. Una parte `needs-fix`:
- resta nel manifest con lo stato e i motivi;
- è nascosta nello studio pubblico;
- nello studio dev (`?studio=dev`) compare con il badge rosso "QA" e i motivi nel tooltip.

Esito attuale (`scripts/avatar/reports/*.qa.json`):

| Parte | Stato | Valori principali |
|---|---|---|
| m capelli slick | ok | faceChange 0,01 |
| m barba short | ok | faceChange 1,63 |
| m felpa | ok | shoulderUp 0,287, neckBump 0,046 |
| m canotta | ok | scaleDev 0,03, shoulderDown 0,138, armShift 0,161, straightEdge 0,46 |
| f top sportivo | **needs-fix** | straightEdge **0,94** (limite 0,70); scaleDev 0,09, armShift 0,221 |

Il top sportivo fallisce per la linea della clavicola disegnata nella variante (già 0,88 nella variante allineata, prima di ogni maschera). Correzione: rigenerare la variante (vedi §16), non ritoccare la linea.

Taratura [Probabile]: le soglie sono tarate su 5 parti (4 accettate a occhio e 1 respinta a occhio, più un allineamento femminile scartato che falliva su neckBump 0,18 e armShift 0,45). Con 20–30 parti vanno ricontrollate: una soglia tarata su 5 esempi può essere troppo larga o troppo stretta.

## 16. Produzione in blocco dei prossimi asset

Prompt (ChatGPT, una variante alla volta, partendo dalla master):
1. allegare la master del genere e chiedere **la stessa inquadratura**: testa alla stessa altezza, spalle allo stesso livello, stessa distanza dalla camera. È la causa del 90 % delle correzioni finora (scala 1,09 nella donna);
2. chiedere di cambiare **una sola cosa** (un capo, un taglio, una barba). Volto, collo e carnagione devono restare quelli della master;
3. per i capi scollati: "anatomia morbida, nessuna linea netta su collo e clavicole" (è ciò che ha fatto fallire il top sportivo);
4. sfondo scuro uniforme, niente gioielli o ciocche sulle spalle se non sono l'oggetto della variante.

Flusso per ogni lotto:
1. salvare le varianti in `art/avatar/inbox/{m,f}_bust_{slot}_{valore}.png` (§17);
2. `python3 -I scripts/avatar/import_batch.py --dry-run`, correggere i file rifiutati;
3. `python3 -I scripts/avatar/import_batch.py` (conversione, righe di `parts.json`, estrazione delle sole nuove parti, `--post`, `QA_REPORT.md`);
4. leggere le righe `QA`. Le parti `needs-fix` si rigenerano, non si forzano con parametri di allineamento più larghi;
5. guardare comunque le miniature in `public/avatar/raster/*/thumb/`: il QA misura la geometria, non lo stile;
6. `npm test` (coerenza manifest ↔ file ↔ catalogo) e `npm run test:interaction`.

Costi per asset (misurati sui file attuali): livello completo 36–100 KB, copia `md` 55–70 % del completo, miniatura 8–16 KB. Estrazione circa 80 s per parte su questo container.

## 17. Import in blocco (`import_batch.py`)

Un solo comando, dalla radice del repository:

```
python3 -I scripts/avatar/import_batch.py --dry-run   # controlla la inbox e stampa il piano: non scrive nulla
python3 -I scripts/avatar/import_batch.py             # importa i file validi, segnala gli altri
```

Nomi dei file in `art/avatar/inbox/`:
- `{g}_{vista}_{slot}_{valore}.png|webp`, es. `m_bust_hair_buzz.png`, `f_bust_top_hoodie.webp`;
- `{g}_{vista}_eyesclosed_{etichetta}.png|webp` per l'overlay a occhi chiusi (§20), es. `m_bust_eyesclosed_base.png`.

`g` = `m`/`f`; `vista` = `bust`/`full` (serve la master di quella vista in `masters.json`); `slot` = `hair`, `beard`, `top`, `eyesclosed`; `valore` = un id del catalogo per quello slot e quel genere. Gli id non sono copiati a mano: `catalog_ids.ts` interroga il `sanitize()` del motore. File accessorio facoltativo `{stesso nome}.json`: `{"part": "top" | "top-reveal", "opts": {...}, "hairLum": 80, "when": {...}}`.

Controlli, prima di scrivere qualunque cosa:

| Controllo | Esito se fallisce |
|---|---|
| nome, genere, vista con master, slot con un tipo di estrazione, valore nel catalogo | rifiutato |
| PNG/WebP leggibile, con canale alpha, sfondo trasparente (≥ 5 % di pixel trasparenti) e soggetto opaco (≥ 5 %) | rifiutato |
| tela della master della vista (1024 × 1536 per il busto) | stessa proporzione ma altra misura: ridimensionato (Lanczos) con avviso; proporzione diversa: rifiutato |
| conflitto: per la stessa opzione esiste già un'altra variante, o lo stesso file di uscita | rifiutato (per sostituirla: togliere prima la sua riga da `parts.json`) |
| stessa opzione con gli stessi pixel già importati | saltato ("already imported") |

Tipo di parte dedotto dallo slot: `hair`, `beard`, `eyes-closed`; `top` diventa `top-reveal` se la stessa opzione è già `top-reveal` per l'altro genere (es. `tank`), altrimenti `top`. Il file accessorio lo sovrascrive.

Poi, solo per i file accettati: WebP lossless in `art/avatar/variants/` (pixel decodificati verificati, RGB sotto l'alpha 0 compreso), righe aggiunte a `parts.json`, estrazione **solo delle nuove righe** (`build_parts.py --variants`) seguita da ritagli, `md/`, miniature, QA, manifest e `QA_REPORT.md` per tutto. Se la build fallisce, `parts.json` e ogni file nuovo vengono ripristinati e le uscite rigenerate con `--post`. Report del lotto: stampato e salvato in `scripts/avatar/reports/last_import.json`.

Idempotente: rieseguire con la stessa inbox non cambia nulla (il test lo verifica con un hash di tutti i file). I file della inbox non vengono mai modificati né cancellati: svuotarla a lotto concluso. Codici di uscita: 0 ok, 2 alcuni file rifiutati (i validi sono comunque importati), 1 build fallita (ripristinata).

## 18. Report QA consolidato

`build_parts.py` riscrive a ogni build `scripts/avatar/reports/QA_REPORT.md`: una riga per asset con genere, vista, opzione, tipo, stato, motivi, metriche, peso dei file full / md / miniatura (KB), riquadro di ritaglio e memoria decodificata full / md. Il file non contiene date: due build identiche danno lo stesso file. I JSON per parte (`*.qa.json`) restano.

Per la CI: `python3 -I scripts/avatar/build_parts.py --post --strict` esce con codice 1 se una parte è `needs-fix` (oggi il top sportivo femminile: fallisce finché non viene rigenerato).

## 19. Master a figura intera (vista `full`): specifiche di produzione

Nessuna immagine esiste ancora. Pipeline e motore la accettano appena viene aggiunta a `masters.json`:

```json
"views": { "bust": { ... }, "full": {
  "master": "art/avatar/masters/m_full_master.webp", "base": "public/avatar/raster/m/full_base.webp",
  "canvas": [1024, 2048], "anchors": { ... } } }
```

- **Inquadratura**: in piedi, vista frontale, stessa persona e stesso look della master busto (`depicts` è condiviso: stessi capelli, barba e t-shirt; pantaloni e scarpe vanno aggiunti a `depicts` se la master li mostra, altrimenti risultano "non illustrati"). Testa e piedi interi, sfondo trasparente, nulla tagliato dal bordo. Tela consigliata 1024 × 2048 (deve essere multipla di 4). Posa come §3 (braccia staccate dal busto, mani aperte). A differenza della tela corpo del §3, **la testa resta** (non si innesta quella del busto): capelli e barba si generano anche su questa master, come parti separate con `view: "full"`.
- **Ancore obbligatorie** (px della tela, misurate sulla master consegnata come per il busto): del volto `eyeL`, `eyeR`, `top`, `mouth`, `chin`, `earL`, `earR`, `neck`; del corpo `shoulderL`, `shoulderR`, `waist` (ombelico, sull'asse del corpo), `wristL`, `wristR`, `kneeL`, `kneeR`, `ankleL`, `ankleR`, `ground` (pixel opaco più basso tra i piedi). `views.py` rifiuta una vista con ancore mancanti, fuori tela o fuori ordine verticale (`top < occhi < bocca < mento < collo < vita < ginocchio < caviglia < ground`).
- **Nomi**: master `art/avatar/masters/{g}_full_master.webp`; varianti `{g}_full_{slot}_{valore}` (inbox); uscite `public/avatar/raster/{g}/full_{slot}_{valore}.webp`, base ridotta `full_base_{valore}.webp`.
- **Motore**: `rasterHasView(g, "full")`, `rasterFrame("full", g)` (dalla sommità a `ground`, 4:5, centrato su `ground`), `composeRaster(config, reference, "full")` (mostra anche corporatura, pantaloni, scarpe e orologio; ciò che non è illustrato in questa vista finisce in `missing`). Senza master `full` queste chiamate lanciano un errore: lo studio controlla `rasterHasView` prima (la modifica a `Customizer.tsx` è descritta in AVATAR_ENGINE.md §8b).
- [Probabile] I parametri di estrazione (finestre di ricerca, filtri) sono tarati sulla scala del busto: con un volto circa 3 volte più piccolo, capelli e barba vanno verificati sulla prima variante reale. Pantaloni e scarpe richiedono un nuovo tipo di estrazione, non ancora scritto: serve la prima variante per tararlo.

## 20. Occhi chiusi (overlay di blink): specifiche di produzione

Nessuna immagine esiste ancora. Motore e pipeline sono pronti:
- **Variante**: dalla master della vista, `{ELEMENTO}` = gli occhi: "the same person with both eyes gently closed, relaxed eyelids, lashes visible; nothing else changes". Stessa inquadratura, sfondo trasparente. Nome nella inbox: `{g}_{vista}_eyesclosed_base.png` (con un'altra etichetta e `when` nel file accessorio per un look specifico, es. `{"when": {"hair": "slick"}}` se una frangia arriva alle palpebre). **V4**: l'overlay contiene pelle e palpebre di UN volto: ogni overlay porta `when` con i 5 campi del preset e `skin` (es. `{"when": {"face":"oval","eyes":"almond","brows":"straight","nose":"straight","lips":"balanced","skin":"#C99270"}}`), altrimenti verrebbe disegnato sopra un altro preset o tono; nome `{g}_{vista}_eyesclosed_base` per p01 sul tono della master, `{g}_{vista}_eyesclosed_{preset}-{tono}` per gli altri.
- **Estrazione** (`part: "eyes-closed"`, livello `eyesClosed`): registrazione sul volto come capelli e barba, con gli occhi esclusi dal confronto (guidano sopracciglia, naso e bocca; la riga di partenza è quella delle sopracciglia, perché a occhi chiusi non ci sono pupille scure); tono della pelle adattato sulle guance sotto gli occhi; si tiene solo la regione degli occhi: un'ellisse per occhio intorno all'ancora, ±0,42 io in larghezza, 0,20 io sopra e 0,18 io sotto, sfumata (`extract_layer.eye_regions`). Il file pubblicato è ritagliato a quella regione.
- **QA** (`qa_thresholds.json`, `eyes-closed`): `faceDiff` ≤ 22, `outsideChange` ≤ 0,5 (nulla cambia fuori dagli occhi), `eyeChange` ≥ 2 (gli occhi sono davvero chiusi). [Ipotesi] tarate solo su fixture sintetiche: da rivedere sulla prima variante reale.
- **Motore**: il manifest elenca gli overlay in `blinks`; `composeRaster()` restituisce `blink` (livello `eyesClosed`) solo se esiste un overlay con QA ok per genere, vista e look. `RasterAvatar` (prop `blink`) lo disegna sotto i capelli anteriori a opacità 0 e lo mostra solo nelle finestre in cui `blinkAt()` (animation.ts) è chiuso almeno a metà (`rasterBlinkWindows`): un timer per bordo di finestra, nessun lavoro per fotogramma. Oggi non esiste alcun overlay: a schermo non cambia nulla.

## 21. Schema degli asset, compatibilità, versioni, validazione (dicembre 2026)

- **Lista di produzione per priorità** (P0/P1/P2, nomi file, prompt, soglie): [AVATAR_ASSET_PRODUCTION_LIST.md](AVATAR_ASSET_PRODUCTION_LIST.md). Sostituisce i conteggi di §4 per tutto ciò che non è ancora consegnato.
- **Schema** (`src/avatar-engine/asset-schema.ts`): ordine dei livelli per la figura intera (`RASTER_LAYER_ORDER`: `accBack`, `hairBack` dietro la base; `topTucked` < `shoes` < `bottom` < `top`; `headAcc`, `accFront` davanti), slot del catalogo completo, politica colori misurata, budget dei file per classe e livello.
- **Compatibilità** (`src/avatar-engine/compat.ts`): regole dichiarative (esclusioni con riparazione, occlusioni, varianti come il top infilato, base ridotta obbligatoria per la canotta, capi `full` per corporatura) verificate da `validate.py` e applicate da `composeRaster` (`repairs`, `hidden`).
- **Versioni**: il manifest porta `files` (hash del contenuto di ogni file pubblicato) e `assetVersion`; chiavi di cache opache `rasterAssetKey(url)` e `rasterVersionedUrl(url)`; changelog in `scripts/avatar/reports/ASSET_CHANGELOG.md`.
- **Validazione CI**: `python3 -I scripts/avatar/validate.py` dopo `build_parts.py` (esce con 1 su livelli o miniature mancanti, box fuori tela, ancore disallineate, id sconosciuti, violazioni di compatibilità, budget superati, hash non aggiornati, file orfani).
- **Caricamento** (`src/avatar-engine/loading.ts`): piano progressivo puro (look corrente al livello necessario → copia md → miniature della scheda → opzioni vicine) ed espulsione per byte decodificati (mai il look a schermo).
