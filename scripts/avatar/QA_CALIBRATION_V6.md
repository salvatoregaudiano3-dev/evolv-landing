# QA V6 — calibrazione dei due controlli con falsi positivi (metodo scritto prima della nuova misura sul lotto V5)

Scritto l'8 dicembre 2026 prima di eseguire i controlli nuovi sulle 32 immagini V5. Le soglie di accettazione
(review / fail) **non cambiano**: cambia solo *che cosa* viene misurato. Tutti gli altri controlli restano invariati.

## 1. Orologi e fasce al polso (`accessory`)

**Difetto del controllo V5.** Il controllo conta i pixel scuri non-pelle in 5 dischi lungo l'avambraccio. Esclude solo
la maschera dell'abito della *guida*. Quando la mano tocca o sfiora i pantaloncini reali, che sono più larghi della
guida, il nero dei pantaloncini viene contato come orologio.

**Insieme etichettato** (`v6cal/wrists.json`, etichette date a vista su ritagli 180–260 px):
- 80 polsi, così ripartiti:
  - 16 figure V4;
  - 8 figure V5 prima del ritocco (le uniche con orologi veri del lotto V5);
  - 16 figure V5 attuali.
- **Positivi (orologio o fascia visibile): 9.** id 16, 18, 22, 24, 28, 29, 30, 36 (uomo), 75 (donna V4 molto piena).
- **Esclusi (polso non visibile: in V4 le mani erano dietro la schiena): 16.** id 8, 9, 40, 41, 44, 45, 48, 49, 52, 53,
  56, 57, 62, 63, 68, 69.
- **Negativi: 55.** Tra questi i 3 falsi positivi V5 (donna formosa, piena e muscolosa) e le 4 donne V5 prima del
  ritocco: **nessun orologio visibile**. Il ritocco V5 dei polsi femminili non serviva.

**Regola V6, fissata prima della misura:**
1. **Pixel candidati:** pixel opachi, scuri, non-pelle. Stessa definizione di V5: L* < L*rif − 35 e fuori dalla
   famiglia pelle.
2. **Regione del polso:** corridoio attorno al segmento gomito→polso della guida, da t = 0,5 a t = 1,15, con raggio
   0,16 · mano. È la zona dei dischi V5.
3. **Componenti estranee:** si raggruppano i pixel candidati in componenti connesse su tutta l'immagine. Una componente
   è *estranea* al polso, e non conta, se:
   - (a) più del 50 % dei suoi pixel cade fuori dal corridoio dilatato di 0,08 · mano (pantaloncini, maglia, capelli,
     bordo della figura), oppure
   - (b) tocca la maschera dell'abito della guida.
4. **Punteggio:** come V5, la quota peggiore di pixel candidati non estranei nei 5 dischi.
5. **Soglie invariate:** review > 0,06, fail > 0,12.
6. **Criterio di accettazione del controllo:** sull'insieme etichettato, 0 falsi negativi tra i 9 positivi (esito
   almeno review) e meno falsi positivi di V5. Se un positivo si perde, il controllo non si usa e lo dichiaro.

## 2. Chiazze sulla pelle (`blotchPct`)

**Difetto del controllo V5.** Ogni blocco 24 px di pelle generata viene confrontato con *un solo colore*, la pelle del
viso del master. Le ombre naturali cambiano anche la cromaticità (sul collo maschile: più scure, più rosse e più
sature), quindi vengono contate come chiazze. Il master maschile da solo fa 16,7 %.

**Metodo V6, fissato prima della misura:**
1. **Modello della pelle fisiologica.** Si prende la pelle del master del genere, tutti i pixel della famiglia pelle
   del master, ombre del collo comprese. Si stima la relazione cromaticità–luminosità con una retta per a* e una per b*
   in funzione di L*: a*(L) e b*(L). È il modo in cui *questa* carnagione cambia colore passando dalla luce all'ombra.
2. **Residuo di un blocco.** Per ogni blocco 24 px di pelle generata: mediana Lab del blocco, poi
   r = ‖(a*, b*)_blocco − (a*(L), b*(L))‖, con L la luminosità del blocco.
   - Un'ombra sposta L e la cromaticità *lungo* il modello: residuo basso.
   - Una chiazza gialla, verde, grigia o arancione esce dal modello: residuo alto.
3. **Variazione fisiologica.** T = 99° percentile dei residui dei blocchi della pelle del master stesso, con un minimo
   di 4. Un blocco è chiazza se r > T.
4. **Bande di posterizzazione** (gradini di luminosità netti nella pelle liscia, come sulle cosce femminili V5):
   - non sono cromatiche, quindi il residuo non le vede;
   - si aggiunge `skinStepPct`: quota di blocchi interni alla pelle generata con un gradino di L* netto. Il gradino è
     la differenza tra le mediane delle due metà del blocco, > 6 L*, mentre la pelle del master nella stessa misura
     resta sotto il suo 99° percentile;
   - non ha soglie storiche: entra come voce di **review** con le stesse soglie di `blotchPct` (1 % / 4 %). È una
     scelta dichiarata qui, prima di vedere i numeri.
5. **`blotchPct` V6** = % di blocchi di pelle generata con r > T. Soglie invariate: review > 1, fail > 4.
6. **Validazione, fatta prima del lotto:**
   - Negativi:
     - pelle dei due master: deve dare ≤ 1 % per costruzione;
     - un'ombra sintetica (L* −15 lungo il modello) sul master: non deve superare 1 %;
     - le gambe della donna formosa V5 e i colli dei busti V5, giudicati puliti a vista.
   - Positivi:
     - chiazze iniettate (`inject_defects` 'smear', 5 semi per genere): devono superare 4 %;
     - le gambe di donna molto snella, snella, atletica e uomo atletico V5, con chiazze e bande viste a vista:
       devono superare almeno la soglia di review.
   - Se un positivo reale non viene preso, lo dichiaro e il giudizio su quell'immagine resta visivo.

## 3. Cosa non cambia
- Tutte le altre metriche e soglie: `coreMaxDiff` 0, `seamDE`, `seamLine`, `offHuePct`, `chromaNoise`,
  `greyResiduePct`, `skinDE`, `armsVisible`, `handsVisible`, `edgeHalo`, `regionDE`, differenze tra corporature.
- Oltre ai controlli automatici, ogni immagine ha una revisione visiva individuale. Un'immagine è approvata solo se
  passa i controlli **e** la revisione visiva.
