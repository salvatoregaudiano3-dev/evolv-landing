# EVOLV — Piano tecnico: personalizzazione inclusiva dell'avatar (V5)

_Dicembre 2026. Questo piano sostituisce le priorità di `AVATAR_ASSET_PRODUCTION_LIST.md` V4: le corporature passano da P2 a priorità 1. I prompt esatti sono nella lista di produzione V5 e il primo lotto, pronto da incollare, è in `AVATAR_CHATGPT_BRIEF.md`.
Etichette: [Certo] misurato o già in produzione; [Probabile] inferenza forte; [ipotesi] da verificare con il test indicato._

## 0. Verità scomode prima del piano

1. **Il brief delle 8 immagini consegnato il 7 dicembre è sospeso.** Era pensato per una sola corporatura e per teste con i capelli disegnati nella base. Con 8 corporature cambiano la base del corpo, la testa di riferimento e l'ordine di produzione.
   - Se hai già generato quelle immagini, conservale: servono come materiale di prova (T4), non come asset finali.
2. **Le corporature moltiplicano i capi, non i volti.** In una pila di livelli raster ogni capo va disegnato su ogni corpo che deve vestire. È il costo dominante del piano: un top costa da 10 a 16 immagini, contro 1 di oggi.
3. **La tela 1024 × 2048 della figura intera potrebbe non essere producibile direttamente da ChatGPT.** [Probabile] L'API offre 1024×1024, 1536×1024 e 1024×1536. L'app dichiara rapporti liberi, ma la misura in pixel non è documentata.
   - Oggi l'importatore rifiuta una figura intera in 2:3: lo abbiamo visto nei test, con il motivo "aspect 0,6667 differs from the master canvas".
   - Prima di generare le figure intere serve la modifica E1 (§6): l'importatore porta una figura 2:3 dentro la tela 1:2 aggiungendo margini trasparenti, senza riscalarla.
4. **Tre delle riduzioni più grandi non sono ancora dimostrate** [ipotesi]. Senza di esse il catalogo completo passa da circa 625 a circa 2.000 immagini. I test T1–T6 del primo e del secondo lotto le confermano o le scartano prima di spendere il grosso della produzione.
   - Tono della pelle trasferito da un render di riferimento.
   - Colore dei capelli da un riferimento.
   - Capi deformati tra corporature vicine.
5. **Regolazione graduale della corporatura: non nella prima versione.** Una dissolvenza tra due corpi crea contorni doppi. Una deformazione condivisa da tutti i livelli è fattibile solo tra corporature vicine e richiede un'estensione del motore (§4).

## 1. Obiettivi e catalogo (per genere)

| Asse | Obiettivo | Soluzione |
|---|---|---|
| Corporatura | 8 | 8 basi reali per vista: nessuna corporatura è ottenuta deformandone un'altra |
| Carnagione | 10 | 1 render di riferimento per tono; tutto il resto per trasferimento (T1/T2) oppure render |
| Preset facciali | 8 | 1 testa per preset (tono master), con le stesse forme di cranio e orecchie |
| Colore occhi | 8 | [Certo] derivato e pubblicato (0 immagini) |
| Acconciature | 20 | 1 render per stile (castano medio), indipendente dalla corporatura |
| Colore capelli | 12 | 11 riferimenti più trasferimento (T5), oppure 1 render per stile × colore |
| Barbe (m) | 10 | 1 render per barba, colore come i capelli |
| Top | 15 | 13 nuovi (la t-shirt è nell'outfit predefinito, la canotta o il reggiseno sportivo è la base) |
| Pantaloni | 10 | 9 nuovi (joggers / leggings predefiniti) |
| Scarpe | 8 | 7 nuove, una sola corporatura, spostate per piede |
| Accessori | 15 | testa: riusati in ogni vista; polso e collo: spostati per ancora; zaino e asciugamano: per corporatura |

Corporature proposte, con id ed etichette neutre, ordinate per larghezza della silhouette e non per "progresso":

| m | f |
|---|---|
| `very-slim` Molto esile | `very-slim` Molto esile |
| `slim` Esile | `slim` Esile |
| `medium` Media (predefinita) | `medium` Media (predefinita) |
| `athletic` Atletica | `athletic` Atletica |
| `muscular` Muscolosa | `muscular` Muscolosa |
| `stocky` Massiccia | `curvy` Formosa |
| `full` Robusta | `full` Robusta |
| `very-full` Molto robusta | `very-full` Molto robusta |

Migrazione dei look salvati con gli id attuali: `slim`→`slim`, `lean`→`medium`, `athletic`→`athletic`, `muscular`→`muscular`, `solid`→`full`, `broad`→`stocky`, `curvy`→`curvy`. Si fa con il meccanismo di migrazione già presente in `customizer-state`.

## 2. Come si riduce il numero di immagini

### 2.1 Base minima e capi additivi ([Certo] nel principio, è la pipeline di oggi)

Oggi la base porta la t-shirt nera disegnata. Per questo la canotta richiede una "base ridotta" per ogni tono, perché scopre pelle che nella base non esiste.

**Nuova base:** il corpo indossa solo intimo sportivo minimo, aderente e nero.
- m: canotta aderente senza maniche e boxer sportivi corti.
- f: reggiseno sportivo a fasce larghe e slip sportivi corti.
- In entrambi i casi a piedi nudi.

Conseguenze:
- Ogni capo **aggiunge** pixel sopra la base e copre l'intimo. Nessun capo contiene pelle, quindi **i capi non si moltiplicano per tono**.
- Le opzioni "canotta" (m) e "reggiseno sportivo" (f) sono la base stessa: 0 immagini. Il meccanismo "base ridotta" non serve più.
- La pelle sta solo nella base (corpo) e nella testa (volto). Il tono moltiplica solo queste due.

### 2.2 Testa separata dal corpo e riusata in tutte le viste

Prima la figura intera doveva avere una testa propria (§19 di AVATAR_AI_ASSET_LIST). Era una scelta di progetto, fatta quando esisteva una sola corporatura, e non il risultato di un test fallito. Con 8 corporature la riprendo, perché è la riduzione più grande.

- La **pila della testa** viene prodotta **una volta sola** alla risoluzione del busto: preset per tono, capelli, colore capelli, barba, colore occhi, accessori della testa, occhi chiusi.
- **Busto:** la pila si sovrappone alla base busto della corporatura scelta, con una traslazione sulle ancore del volto. Le basi busto di tutte le corporature sono generate con la testa nella stessa posizione.
- **Figura intera:** la stessa pila viene ridotta (fattore dalle pupille, circa 0,3) e posata sulle ancore del volto della base intera.
- **Effetto:** acconciature, colori, barbe, preset, occhi chiusi e accessori della testa non si moltiplicano né per corporatura né per vista.
- **Confine:** la testa finisce alla linea della mandibola. Collo e sotto-mento appartengono al corpo, quindi una corporatura robusta mostra un collo pieno con qualunque volto (§3.2).
- **Rischio** [ipotesi]: la giunzione del collo e la differenza di prospettiva tra il ritratto a 85 mm e la figura intera. A circa 180 px di altezza della testa dovrebbe essere trascurabile. Test **T4** sul primo lotto.
- **Ripiego:** se T4 fallisce, capelli e barbe si producono anche per la vista intera, circa +40 immagini per genere.

### 2.3 Basi di testa con capelli corti

Oggi la master maschile ha la barba corta e i capelli `crop` disegnati, e quella femminile la coda. Con capelli nella base non si può offrire un taglio **più corto** di quello disegnato.

- **Nuova testa p01:** m con capelli rasati a 3 mm e volto rasato; f con i capelli tirati indietro in uno chignon nascosto dietro la testa.
- Ogni acconciatura e ogni barba diventa un livello che aggiunge pixel.
- `crop`, `slick` (m) e `ponytail` (f) si estraggono per differenza tra le vecchie master e la nuova testa. [Probabile] La registrazione esiste già.

### 2.4 Trasferimento del tono guidato da un riferimento [ipotesi — T1, T2]

V4-B ha bocciato la ricolorazione della pelle senza riferimenti (ΔE 6,3 contro la soglia di 2,3, `AVATAR_COLOUR.md` §4). Quel metodo non usava statistiche del tono bersaglio.

**Nuovo metodo:** per ogni tono esiste un render reale, la testa p01 in quel tono. Da quel render e da p01 nel tono master si ricava una tabella di trasformazione Lab per fasce di luminanza, misurata sulla stessa faccia con la stessa luce. La tabella si applica alle maschere di pelle:
- degli altri preset;
- delle basi di tutte le corporature.

- **Validazione:** 2 render di controllo per genere, `p02~fair` (testa) e `full_base_medium~fair` (corpo), confrontati con la versione derivata. La soglia è la stessa di V4-B: ΔE medio per fascia ≤ 2,3, nessuna banda, nessun pixel bruciato.
- **Se passa:** i toni costano 9 render per genere invece di 72 (teste) + 144 (corpi).
- **Se fallisce per i toni lontani** (porcelain, deep: in V4-B saturazione e bande): si rendono le basi solo per quei toni, oppure si generano tutte.

### 2.5 Colore dei capelli da riferimento [ipotesi — T5]

V4-B ha bocciato la tinta da sorgente nera: la luminanza amplifica il rumore e i colori chiari bruciano.

**Nuovo metodo:**
- ogni acconciatura è resa in **castano medio** (#5A3C28, L* circa 30): scurire comprime, schiarire parte da un livello più alto;
- per ogni colore esiste **un render reale** di riferimento, su uno stile con molta superficie di capelli (f `long`, m `shoulder`), da cui si ricava la tabella di trasformazione.

Validazione: 1 render di controllo (`f_bust_hair_bob~platinum`). Se la famiglia chiara (ash, honey, platinum, silver) fallisce, ogni stile riceve anche una sorgente bionda: +20 immagini per genere. Le sopracciglia seguono la stessa tabella (la maschera è già pronta, §3 di AVATAR_COLOUR).

### 2.6 Capi tra corporature vicine [ipotesi — T3]

Ogni capo viene reso su **5 corporature ancora**: `very-slim`, `medium`, `muscular`, `stocky`/`curvy` e `very-full`.
- Le altre 3 si ottengono **interpolando la deformazione** tra le due ancore vicine: `slim` tra very-slim e medium, `athletic` tra medium e muscular, `full` tra stocky/curvy e very-full.
- La deformazione usa le ancore del corpo (spalle, vita, fianchi, ginocchia, polsi; §19) e una griglia a spline.
- Il calcolo è **fuori linea, nella pipeline**: escono livelli derivati, come oggi per il colore occhi, senza modifiche al motore in esecuzione.

- **Validazione T3**, gratuita: l'outfit predefinito (t-shirt più pantalone) esiste per **tutte e 8** le corporature nel lotto 1. Si deriva `slim`, `athletic` e `full` dalle ancore e si confronta con il render reale. Criteri:
  - sovrapposizione della silhouette ≥ 0,97;
  - grana del tessuto ≤ 2,0 (soglia di V4-B);
  - deformazione locale ≤ 8 %;
  - revisione a vista delle pieghe.
- **Se una coppia fallisce,** quella corporatura riceve render propri per ogni capo.

### 2.7 Oggetti piccoli spostati per ancora [Probabile]

- **Scarpe:** il livello si divide per piede (componenti connesse) e ogni scarpa si sposta sull'ancora `ankle` della corporatura. Il piede cambia poco tra corporature.
- **Orologio, bracciale, anello:** sul polso.
- **Catena e cuffie al collo:** sull'ancora `neck`, con scala dalla larghezza del collo.
- Fatto **fuori linea**, produce file derivati per corporatura di pochi KB.

### 2.8 Riepilogo: numero minimo di immagini

Per genere, f / m. "Lancio ricco" significa: 8 corporature, 10 carnagioni, 8 preset, 12 acconciature, 12 colori, 6 barbe, 8 top, 6 pantaloni, 5 scarpe, 9 accessori.

| Lotto | Contenuto | Lancio ricco (riduzioni ok) | Completo (riduzioni ok) | Completo (riduzioni fallite) |
|---|---|---|---|---|
| 1 Figura intera e corporature | testa p01, 8 basi busto, 8 basi intere, outfit predefinito ×8 intero, t-shirt ×8 busto | 33 / 33 | 33 / 33 | 33 / 33 |
| 2 Volti e carnagioni | 7 preset, p01 in 9 toni, 2 di controllo | 18 / 18 | 18 / 18 | 223 / 223 (preset × toni, basi × toni) |
| 4 Capelli | stili più riferimenti colore | 23 / 23 | 31 / 31 | 240 / 240 |
| 4 Barbe | — | 0 / 6 | 0 / 10 | 0 / 120 |
| 5 Top | nuovi × 5 ancore × 2 viste | 60 / 60 | 130 / 130 | 208 / 208 |
| 5 Pantaloni | nuovi × 5 ancore | 25 / 25 | 45 / 45 | 72 / 72 |
| 5 Scarpe | — | 4 / 4 | 7 / 7 | 7 / 7 |
| 5 Accessori | testa 8, polso 3, collo 2×2, zaino e asciugamano 2×5×2 | 9 / 9 | 35 / 35 | 75 / 75 |
| 6 Animazioni | occhi chiusi per preset | 8 / 8 | 8 / 8 | 80 / 80 |
| **Totale per genere** | | **180 / 186** | **307 / 317** | **938 / 1.058** |
| **Totale** | | **≈ 366** | **≈ 625** (+1 controllo capelli; +40 se la famiglia bionda fallisce) | **≈ 2.000** |

Per confronto, la lista V4 prevedeva circa 1.730 immagini (34 + 193 + circa 1.500), con le corporature solo in P2.

**Lotto 3 (parità uomo/donna)** non è un lotto di immagini: è una regola. Ogni lotto ha lo stesso numero di immagini per genere e non si chiude con un genere indietro. Le barbe, solo maschili, sono l'unica differenza.

[Probabile] Con ChatGPT nel piano gratuito, i limiti giornalieri di generazione rendono lunghe anche 366 immagini. Non attiviamo servizi a pagamento; la scelta del piano ChatGPT resta tua.

## 3. Viso e corporatura

### 3.1 Valutazione
Legare la forma del viso alla corporatura, per esempio corpo robusto implica viso tondo, sarebbe falso: nella realtà ogni combinazione esiste. Ridurrebbe anche le combinazioni e introdurrebbe uno stereotipo.

**Decisione:** viso e corpo restano **indipendenti**. Nessun accoppiamento automatico, nessun "viso consigliato".

### 3.2 Coerenza garantita dalla costruzione
- Collo, sotto-mento e trapezi appartengono alla base del corpo. Su una base `very-full` il collo è pieno con qualunque preset, quindi la giunzione è coerente.
- Tutti i preset condividono cranio, attaccatura e orecchie: capelli e accessori della testa calzano su ogni viso.

### 3.3 Gamma dei preset
I preset coprono già visi magri (p02, p03) e morbidi (p04). Propongo di sostituire **p08 "Gentle"** (m e f, in P2, ancora senza immagini) con **p08 "Full"**: viso pieno, guance piene, mandibola morbida e arrotondata. Così le persone con visi pieni hanno un preset che le rappresenta, a prescindere dalla corporatura.
- La modifica tocca solo i dati: tupla in `face-presets.ts`, m `round, almond, soft, wide, full` e f `round, round, soft, button, full`.
- **Da approvare:** non l'ho applicata.

## 4. Regolazione graduale della corporatura

| Tecnica | Esito |
|---|---|
| Dissolvenza tra due basi | ❌ contorni doppi su braccia e fianchi, e i capi non si allineano |
| Scala o allungamento globale | ❌ deforma testa, mani e piedi: proprio la deformazione innaturale da evitare |
| **Deformazione condivisa** (una sola griglia, applicata a base, capi e accessori; testa, mani e piedi bloccati) | [ipotesi] plausibile **solo tra corporature vicine della stessa famiglia** (very-slim↔slim↔medium, medium↔athletic). L'ombreggiatura anatomica (definizione muscolare, morbidezza) non si interpola: la silhouette cambia, la luce sul corpo no. |
| Corporature intermedie precalcolate | ❌ va precalcolato ogni capo per ogni passo: troppi byte |

**Raccomandazione:**
- **v1:** 8 corporature discrete, con miniature reali e anteprima immediata.
- **v2, opzionale,** solo dopo il test **T6** (fuori linea, sulle 8 basi del lotto 1): un controllo "−/+" che sposta di al massimo un terzo di passo verso la corporatura vicina della stessa famiglia.
  - Criteri di T6: deformazione locale ≤ 8 % e grana ≤ 2,0; nessuna estrapolazione oltre `very-slim` e `very-full`.
  - Richiede una deformazione a griglia in esecuzione: WebGL o canvas sul web, Skia `drawVertices` in React Native.
  - È un'estensione motivata del motore, non una riscrittura. In RN è il primo caso che giustifica Skia.

## 5. Nessuna gerarchia tra corporature

Regole vincolanti:
1. **Nessuna corporatura si sblocca con i livelli, le serie o gli acquisti.** Tutte e 8 sono disponibili dal primo giorno.
2. **L'evoluzione non legge e non scrive la corporatura.** [Certo] È già scritto in `evolution.ts` (riga 6), con test, e il modulo blocca frasi come "get lean/ripped/toned".
3. **Etichette descrittive, ordine per larghezza.** Nessun "fit", "healthy", "ideal", "goal" e nessun prima/dopo. Predefinita `medium`. Nell'onboarding la corporatura si sceglie, non si suggerisce.
4. **Prompt con la stessa dignità per ogni corpo:** stessa postura eretta e rilassata, stessa espressione serena, stessa luce e cura. Nessuna caricatura né esagerazione, nessuna espressione triste o postura curva.
5. **Testi della landing:** la timeline mostrava l'avatar passare da `lean` (giorno 1) a `strong` (giorno 365), cioè la gerarchia vietata.
   - **Corretto in questo commit:** la corporatura resta quella scelta in tutti gli stadi.
   - Il testo "posture, energy and attributes begin to shift" è diventato "Its body stays exactly as you chose it".
6. **Nessun dato sanitario dedotto dalla corporatura,** né nell'app né nell'analisi.

## 6. Modifiche tecniche necessarie (motivate, nessuna riscrittura)

| # | Modifica | Dove | Motivo | Quando |
|---|---|---|---|---|
| E1 | Importatore: figura intera 2:3 portata dentro la tela 1:2 con margini trasparenti; nomi `{g}_{view}_base_{build}[~{tone}]`, `{g}_full_outfit-default_{build}`, suffisso `~{build}` per i capi | `import_batch.py` | ChatGPT [Probabile] non produce 1:2; nuova dimensione corporatura | **prima del lotto 1** |
| E2 | 8 corporature per genere più migrazione degli id; p08 "Full" se approvato | `catalog.ts`, `config.ts`, `customizer-state` | catalogo | lotto 1 |
| E3 | Base scelta per corporatura e vista (`masters.json` → `bases[build]`) | `raster.ts` `composeRaster`, `views.py`, `validate.py` | oggi una base per vista | lotto 1 |
| E4 | Pila della testa composta sulle ancore del volto: traslazione nel busto, riduzione nella figura intera | `composeRaster` (gruppo testa con trasformazione), adapter RN | §2.2 | lotto 1 (T4) |
| E5 | Trasferimento guidato da riferimento: tono e colore capelli → livelli derivati; il motore disegna derivati anche sopra i capelli e sulla base | `colour.py`, `raster.ts` | §2.4–2.5 | lotti 2 e 4 |
| E6 | Deformazione fuori linea dei capi tra corporature ancora → livelli derivati per corporatura | `scripts/avatar/warp.py` (nuovo) | §2.6 | lotto 5 (T3 già nel lotto 1) |
| E7 | Spostamento per ancora di scarpe e accessori piccoli → derivati per corporatura | `warp.py` | §2.7 | lotto 5 |
| E8 | Deformazione in esecuzione per la regolazione graduale | motore web più Skia RN | §4 | opzionale, dopo T6 |

Il kit React Native riceve E3, E4 ed E5 attraverso l'adapter. La porta v1 dell'app resta invariata finché bastano `editorExtension()` e i livelli; E8 richiederebbe una porta v2.

## 7. Editor definitivo

- **Ordine delle schede:**
  - Corpo: corporatura, carnagione;
  - Volto: preset, occhi;
  - Capelli: stile, colore, barba;
  - Abbigliamento: top, pantaloni, scarpe;
  - Accessori.
- **Vista predefinita:** Figura intera appena il lotto 1 è importato.
- **Miniature:** sempre crop dell'immagine reale, mai icone.
  - Corporatura: silhouette dalla base intera.
  - Carnagione: crop del volto nel tono.
  - Preset: crop del volto.
  - Capelli e barbe: crop della testa.
  - Capi: crop sul corpo `medium`.
  - [Certo] Il meccanismo esiste già (tile del manifest o crop sulla master, `cropThumb.ts`).
- **Anteprima grande e tempo reale:** già così nello studio V4. Le opzioni senza immagine restano disattivate e non vengono offerte (regola attuale).
- **Prestazioni** [ipotesi]: con base e capi per corporatura cresce il numero di file, non il costo per fotogramma. Il precaricamento va limitato alla corporatura scelta più le miniature. Si misura con `tests/avatar-soak.mjs` dopo il lotto 1.

## 8. Test che decidono la produzione

| Test | Immagini usate | Criterio | Se fallisce |
|---|---|---|---|
| T1 tono testa | p01 in 9 toni, p02 master, `p02~fair` | ΔE per fascia ≤ 2,3, nessuna banda | toni × preset da rendere (+63 per genere) |
| T2 tono corpo | basi master, `full_base_medium~fair` | idem su pelle del corpo | basi × toni da rendere (+144 per genere) |
| T3 capi tra corporature | outfit predefinito ×8 (lotto 1) | sovrapposizione ≥ 0,97, grana ≤ 2,0, deformazione ≤ 8 %, revisione a vista | render dei capi per quella corporatura |
| T4 testa innestata | testa p01 più base intera `medium` | giunzione al collo, scala dalle pupille, revisione a vista | capelli e barbe anche per la vista intera (+40 per genere) |
| T5 colore capelli | stili castani, 11 riferimenti, `bob~platinum` | soglie `HAIR_QA` di V4-B | render per stile × colore |
| T6 regolazione graduale | 8 basi più outfit (lotto 1) | §4 | solo corporature discrete |

Ordine di produzione: lotto 1 → T3, T4, T6 → lotto 2 → T1, T2 → lotto 4 → T5 → lotti 5 e 6. Nessun lotto successivo parte prima del verdetto del test che ne decide il numero di immagini.
