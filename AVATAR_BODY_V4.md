# EVOLV — Rifinitura corporature V4 (validazione, non produzione)

_7 dicembre 2026. Parte dal pilota V3 (`AVATAR_PILOT_V3.md`)._

**Codice:**
- `scripts/avatar/mpfb/render_guides.py`: corporature V4, `--bust-res`, ancore dei gomiti;
- `scripts/avatar/mpfb/calibrate.py`: taratura con arti, collo e statura;
- `scripts/avatar/mpfb/builds_targets_v4.json`: bersagli di differenziazione;
- `scripts/avatar/mpfb/builds_sheet.py`: fogli di confronto;
- `scripts/avatar/pilot_v4.py`: avatar di prova.

**Guide nel repository:** `art/avatar/guides_v4/` (busto 1536×1536, figura intera 1024×2048). **Fogli:** `scripts/avatar/reports/body_v4/`.

Etichette di affidabilità:
- **[Certo]** misurato qui;
- **[Probabile]** inferenza forte;
- **[ipotesi]** non provato.

## Sintesi: sagome migliorate; avatar vestiti non ancora pronti, soprattutto i femminili

| Punto | Esito | |
|---|---|---|
| Altezza separata dalla corporatura | statura uguale (±1 %) per tutte le 16 corporature; stocky non è più più bassa | [Certo] |
| Scarti V3 | 3 su 4 entro ±3 %; spalle dell'uomo very-full da −12 % a −5 % | [Certo] |
| Taratura V4 (9 misure) | 12 corporature su 14 entro ±3 %; very-full con collo +10/+14 % | [Certo] |
| Differenziazione delle sagome | il lato magro si separa di più (uomo very-slim↔medium dal 12 al 17 %), ma slim↔medium solo 8–9 %; muscular↔stocky al 6 % | [Certo] |
| Tela del busto 1536×1536 | **le corporature si vedono nel busto** (prima tutte tagliate a 1024); sul motore servono 5 interventi; +50 % di memoria per livello | [Certo] |
| Avatar vestiti, uomo | le 8 corporature si distinguono vestite, in progressione; 7 su 8 con le braccia visibili | [Certo] |
| Avatar vestiti, donna | **6 su 8 con le braccia dietro la schiena**, strisce chiare ai fianchi, gambe più scure del viso | [Certo] |
| Controlli automatici | 0 superati, 3 da rivedere, 17 bocciati su 20 | [Certo] |

**Le sagome sono pronte per la tua revisione; le immagini vestite no.**

## 1. Corporature

### 1.1 Cosa è cambiato [Certo]

**Altezza separata dalla corporatura.**
- Prima: stocky usava la macro altezza a 0,4 ed era più bassa delle altre.
- Ora: tutte partono da 0,5, e la taratura porta la **statura di ogni corporatura a quella della media** con peso 4 volte maggiore delle larghezze.
- Esito: statura entro ±1 % per tutte le 16 corporature.

**Si tarano 8 misure invece di 4.**
- Prima: spalle, petto, vita, fianchi.
- In più ora: braccio, coscia, polpaccio, collo. Il catalogo del motore (`catalog.ts`) le ha già: `arm`, `thigh`, `calf`, `neck`.
- Le misure degli arti sono prese di traverso all'arto:
  - braccio al 55 % spalla→gomito;
  - coscia al 50 % bacino→ginocchio;
  - polpaccio al 35 % ginocchio→caviglia;
  - collo a metà mento→base del collo.

**Metodo di taratura.**
- Si misura su MPFB2 l'effetto di ogni target (matrice completa, non solo la diagonale).
- Poi, per ogni corporatura, minimi quadrati con limiti (`scipy.optimize.lsq_linear`) in 10 iterazioni (tre giri).
- Quando un target arriva al limite di ±1 (la causa degli scarti V3), entra un target secondario, penalizzato perché lavori solo se serve:

| Misura | Target secondario |
|---|---|
| spalle | `torso-vshape` |
| petto e vita | `torso-scale-horiz` |
| fianchi | `hip-scale-horiz` |

**Differenziazione** (`builds_targets_v4.json`): i rapporti con la media cambiano solo dove le corporature erano troppo vicine. Il resto segue il catalogo.

| Corporatura | Spalle | Petto | Vita | Fianchi | Braccio | Coscia | Polpaccio | Collo | Catalogo (spalle / braccio) |
|---|---|---|---|---|---|---|---|---|---|
| very-slim | 0,89 | 0,86 | 0,87 | 0,90 | 0,72 | 0,80 | 0,82 | 0,84 | 0,90 / 0,78 |
| slim | 0,945 | 0,93 | 0,935 | 0,95 | 0,86 | 0,90 | 0,91 | 0,92 | 0,95 / 0,89 |
| athletic | 1,07 | 1,07 | **0,98** | 1,00 | 1,14 | 1,07 | 1,07 | 1,07 | 1,05 / 1,11 |
| curvy | 1,00 | 1,08 | 1,06 | **1,23** | 1,07 | 1,20 | 1,10 | 1,00 | (catalogo) |

Athletic ha ora la vita **più stretta** della media: è la definizione.

**Macro di carattere** (peso, muscolo, proporzioni) riviste per corporatura:
- athletic: meno peso, più muscolo;
- curvy: più volume a glutei e fianchi;
- full: un po' di pancia morbida.

Vedi `BUILDS` in `render_guides.py`.

**Da sapere [Certo]:**
- I bersagli di slim, very-slim, athletic e curvy **non coincidono più con `catalog.ts`**. Il prototipo vettoriale del motore usa ancora i valori vecchi.
- Per tenerli coerenti, `catalog.ts` va aggiornato con questi rapporti. Non l'ho toccato: è una tua decisione, piccola e reversibile.

### 1.2 Esito della taratura [Certo]

Fonte: `builds_fit_report_v4.json`, 9 misure × 14 corporature (la media è il riferimento).

**12 corporature su 14 hanno uno scarto massimo entro ±3 %.** Restano fuori:

| Corporatura | Scarto residuo |
|---|---|
| m very-full | collo +10 %, spalle −5 % |
| f muscular | collo +5 % |
| f very-full | collo +14 %, spalle −10 %, vita −9 % |

**I quattro scarti segnalati in V3:**

| Corporatura | Misura | V3 | V4 |
|---|---|---|---|
| m very-full | spalle | −12 % | −5 % |
| f muscular | vita | −13 % | entro ±3 % |
| f full | vita | −10 % | entro ±3 % |
| m full | vita | −6 % | entro ±3 % |

**Limite:** le corporature very-full hanno il collo più largo e le spalle più strette del catalogo. Con la macro peso al massimo, MPFB2 ingrossa il collo più di quanto il target `measure-neck-circ` riesca a togliere. Il target è già a −1.

**Un errore corretto durante la prova [Certo]:**
- La prima taratura misurava la coscia al 30 %, dove le cosce si toccano. Il fit gonfiava la parte alta esterna della coscia: rigonfiamenti quasi caricaturali su athletic, muscular e very-full.
- Ora la coscia si misura al 50 %, conta la metà e il suo target è limitato a ±0,6.
- Resta un fianco largo sulla donna muscular, dove il target secondario dei fianchi è a 1,0.

### 1.3 Quanto sono più distinte [Certo]

Misura: differenza tra le sagome di figura intera di due corporature, cioè 1 − sovrapposizione (IoU).

| | V3 | V4 |
|---|---|---|
| uomo very-slim ↔ medium | 12 % | **17 %** |
| uomo slim ↔ medium | 7 % | 9 % |
| uomo very-slim ↔ slim | 7 % | 9 % |
| uomo medium ↔ athletic | 10 % | 12 % |
| uomo muscular ↔ stocky | 20 % | **6 %** |
| donna very-slim ↔ medium | 14 % | 16 % |
| donna slim ↔ medium | 7 % | 8 % |
| donna medium ↔ athletic | 12 % | 14 % |

**Lettura:**
- Il lato magro si separa di più, ma **slim resta vicina a medium** (8–9 %). Il catalogo stesso le mette al 5 % di distanza; io ho portato la distanza a circa il 6–7 % sulle misure.
- Separarle ancora vorrebbe dire scostarsi dal catalogo più di così. È una decisione di prodotto.
- **muscular e stocky scendono dal 20 % al 6 %.** La differenza "grande" di V3 era quasi tutta altezza (stocky più bassa). Senza, le due sagome di fronte sono simili: stocky ha la vita più larga e il torace più pieno, muscular le braccia più grosse.

**Fogli:**
- `builds_v4.jpg`: le 16 sagome;
- `builds_before_after.jpg`: V3 e V4 sovrapposti.

## 2. Avatar fotorealistici di prova, stesso abbigliamento

### 2.1 La prova [Certo]

- **16 figure intere**, una per corporatura e genere: stessa t-shirt nera e pantaloncini neri, stesso seme, stesso prompt a parte le parole della corporatura. 25 passi, 5–6,5 minuti l'una su CPU.
- **4 busti su tela larga** (very-slim e very-full per genere).
- Fogli:
  - `m_full_same_outfit.jpg`, `f_full_same_outfit.jpg`;
  - `m_wbust.jpg`, `f_wbust.jpg`.

### 2.2 Le corporature si vedono anche vestite?

**Uomo: sì [Certo, a vista].**
- Da very-slim a very-full la progressione si legge in gambe, braccia, torace e t-shirt.
- Very-slim, slim e athletic restano vicine tra loro, come le sagome (§1.3).
- Difetti:
  - medium ha le braccia dietro la schiena;
  - muscular, stocky e full hanno un orologio non richiesto;
  - very-slim ha braccia troppo muscolose per la corporatura.

**Donna: solo in parte [Certo, a vista].**
- Gambe e fianchi cambiano chiaramente.
- Il busto meno: la t-shirt larga copre la vita, e **6 figure su 8 hanno le braccia dietro la schiena**.
- Ai fianchi di athletic, muscular e curvy restano **strisce chiare** (zone fuori dalla figura che il ritaglio non ha tolto).
- Le gambe sono più scure del viso: `skinDE` 7–8, sopra soglia.

**Busti su tela larga: sì [Certo, a vista].** Very-slim e very-full si distinguono subito per spalle e torace, cosa impossibile a 1024. Restano:
- la linea sottile sotto la mascella sulla donna very-full (vista anche da `seamLine`);
- bordi della t-shirt sfumati sull'uomo very-full;
- pieghe accentuate sul collo dell'uomo very-slim.

### 2.3 Controlli automatici [Certo]

| Gruppo | Superati | Da rivedere | Bocciati |
|---|---|---|---|
| Figure intere, uomo | 0 | 0 | 8 (soprattutto `seamLine`) |
| Figure intere, donna | 0 | 1 | 7 (`blotchPct`, `seamDE`, `skinDE`) |
| Busti larghi | 0 | 2 | 2 |
| **Totale** | **0** | **3** | **17** |

A vista le bocciature femminili sono giuste.

Sulle figure intere maschili `seamLine` (nato in V3 per il collo del busto) segna 8–15. A occhio il collo maschile a figura intera è accettabile: **probabile falso positivo** su una testa piccola, dove la linea della mascella è a pochi pixel dal bordo della maschera [Probabile].

### 2.4 Due errori miei, trovati e corretti durante la prova [Certo]

1. **Mani nere.** Lo strato iniziale dipingeva le mani nere come i pantaloncini, e il modello nascondeva le braccia. Ora le mani restano pelle.
2. **Braccia lungo i fianchi.** Con le braccia lungo i fianchi nella guida, lo strato dipingeva di nero le braccia fino al gomito: maniche lunghe, braccia dietro. Sono tornato alle braccia leggermente staccate, con il prompt "both hands visible". Ha funzionato per l'uomo, non per la donna.

## 3. Tela del busto 1536×1536

### 3.1 Cosa ho verificato [Certo]

- **Guide.** Le guide MPFB2 del busto sono rese a 1536×1536. La testa ha la stessa scala e cade sulle ancore della master spostate di +256 px in x (residui 5–22 px, come in V3).
- **Spazio.** Larghezza del corpo nel busto, alla riga del petto:

| Corporatura | Larghezza (px su 1536) |
|---|---|
| uomo very-slim | 986 |
| uomo medium | 1 164 |
| uomo very-full | 1 350 |
| donna very-slim | 829 |
| donna very-full | 1 158 |

  Prima tutte erano tagliate a 1 024: ora **le corporature si leggono anche nel busto**.
- **Bordi.** Per l'uomo muscular, stocky, full e very-full **le braccia toccano i bordi in basso**: very-full da 707 px sotto il mento in giù, muscular, stocky e full da 796–834 px (avambracci e mani). Le spalle stanno dentro.

### 3.2 Compatibilità con il motore V5 [Certo]

Fonte: analisi del codice; nessuna modifica fatta; 122 test su 122 passano oggi.

**Cosa funziona già.** Il motore legge la tela di ogni vista dal manifest:
- `raster.ts:328`, `:475`, `:804`;
- l'animazione ruota attorno a `canvas.w/2`;
- le inquadrature del viso e le miniature usano le ancore.

**Cosa va cambiato** (5 punti; nessuno riscrive il motore):
1. **Inquadratura del busto** (`raster.ts:893`): oggi è larga quanto la tela. A 1536 la testa apparirebbe a 2/3 della dimensione attuale. Serve una larghezza fissa (1024) centrata sul collo. **Senza questo, la testa in app si rimpicciolisce.**
2. **Costanti 1024×1536:**
   - `BUST` in `raster.ts:297`: memoria, livello di risoluzione e riserve;
   - `VIEW_CANVAS` in `asset-schema.ts:26`;
   - `FULL_VIEW_FACTOR` (`:187`), che si invertirebbe;
   - i budget dei file.
3. **Riquadro degli occhi:** `colour.ts:70` (`eyeBox`) e i livelli colore derivati, da spostare di +256.
4. **Python:**
   - `build_parts.py:65`;
   - `import_batch.py:73`;
   - `masters.json` (tela e ancore);
   - il contratto §1, che va riscritto ("tela BUSTO 1024×1536").
5. **Test:**
   - `avatar-engine.test.ts:205, 304, 387`;
   - `avatar-assets.test.ts:77, 258`;
   - `test_pipeline.py:57`;
   - `test_v5_import.py`.

**Allineamento dei livelli.** Ogni livello si disegna al suo riquadro, in px della tela.
- Spostare tutto di +256 è esatto: 256 sta sulla griglia di 4 px, e nel livello md diventa 192.
- **Le teste devono stare nello stesso spazio del busto.** V4 disegna le parti della testa senza trasformazione, V5 attraverso `body.head`. Quindi si spostano anche teste, parti della testa, ammiccamenti e livelli derivati. Le trasformazioni della figura intera vanno ricalcolate.
- Mescolare nello stesso manifest master a 1536 e parti a 1024 **non è supportato**. Le strade sono due: migrare i riquadri, oppure aggiungere un campo `origin` per vista.

**Master precedenti.**
- Spostarle è esatto, ma **il riempimento trasparente non basta**: le master attuali sono tagliate ai bordi della tela, quindi le spalle finirebbero con una riga dritta a x=256 e x=1280.
- Le basi del busto vanno **rigenerate sotto la mascella**. È quello che fa già la pipeline: la testa resta bit per bit, il corpo si rifà. Lo stesso vale per i capi larghi quanto la tela (felpa).

### 3.3 Memoria e prestazioni su telefono [Certo per i byte, Probabile per l'effetto]

| | 1024×1536 | 1536×1536 |
|---|---|---|
| Un livello a tela intera, decodificato | 6,3 MB | 9,4 MB (+50 %) |
| Livello md (×0,75) | 3,5 MB | 5,3 MB |
| Look tipico (base, top, capelli, barba, occhi, ammiccamento), piena | ≈ 10,9 MB | ≈ 14,0 MB; ≈ 15,7 MB se il top è largo quanto la tela |
| Look tipico, md | ≈ 6,1 MB | ≈ 7,9 MB |

**Limiti:**
- `LOOK_DECODED_BUDGET` bust è 16 MB: il caso peggiore (15,7 MB) è al limite.
- Il caricamento progressivo decodifica md e piena insieme: ≈ 22–24 MB.
- Con il budget di 48 MB dei telefoni deboli si tengono in cache circa 3 look invece di 4.
- Più memoria e decodifica significano un primo disegno un po' più lento sui telefoni deboli [Probabile]. Non è misurato su un dispositivo.

**Riduzione possibile [Probabile]:** i livelli che non arrivano ai lati (teste, capelli, barba, occhi) restano ritagliati e non crescono. Crescono solo la base e i capi larghi.

### 3.4 Volto 1024×1536 e figura intera 1024×2048

- **Volto 1024×1536.** Coincide con la tela attuale del busto, quindi la testa e il viso restano come sono.
  - Il modo più semplice di tenerlo è come **ritaglio centrale** (x 256–1280) della tela del busto da 1536, non come terza tela.
  - Così volto e busto condividono gli stessi pixel della testa, invece di due copie da tenere allineate [Probabile].
- **Figura intera 1024×2048.** Invariata. La testa vi entra scalata da quella del busto, come in V3.

## 4. Coerenza tra volto, busto e figura intera [Certo]

- **Volto:** i pixel della testa sono quelli della master in tutte le 20 prove (`coreMaxDiff` 0). Non ho mai ridotto la testa nel busto.
- **Busto largo:** stessa testa, stessa scala, spostata di +256 px. Le guide MPFB2 cadono sulle ancore spostate (residui 3–22 px, come in V3).
- **Figura intera:** la testa della master è scalata sulle ancore MPFB2 (stessa trasformazione di V3). La corporatura è la stessa guida tarata del busto, con la stessa statura per tutti.
- **Limite:** il corpo del busto e quello della figura intera sono generati separatamente. A parità di corporatura il disegno della t-shirt e le pieghe non coincidono. Il motore non li mostra mai insieme, ma uno stesso capo può sembrare leggermente diverso passando dalla vista busto alla figura intera [Probabile].

## 5. Cosa propongo

1. **Approva o correggi le sagome** (`builds_v4.jpg`, `builds_before_after.jpg`). Due decisioni tue:
   - slim va separata ancora di più da medium, scostandosi dal catalogo?
   - stocky e muscular così simili di fronte vanno bene?
2. **Aggiornare `catalog.ts`** con i rapporti V4 di very-slim, slim, athletic e curvy, così prototipo vettoriale e immagini restano coerenti. Piccola e reversibile; non l'ho fatta.
3. **Tela del busto 1536×1536: sì, ma in un passo a parte.** Serve un ramo dedicato al motore (i 5 interventi di §3.2, test compresi) prima di rigenerare le basi.
   - Senza la correzione dell'inquadratura la testa in app si rimpicciolisce.
   - Con i capi larghi quanto la tela, la memoria di un look arriva al limite.
4. **Prima di produrre:** un nuovo giro sulle figure intere femminili (braccia, strisce chiare, tono delle gambe). Proposta [ipotesi]:
   - strato iniziale con le braccia in colore pelle ben separate;
   - forza 0,93;
   - correzione del tono della pelle anche sulle gambe;
   - taglio dell'alfa più vicino alla guida.

   Costa circa un'ora di CPU per le 8 figure.
5. **Ritarare `seamLine` sulle teste piccole** delle figure intere, oggi probabile falso positivo.
