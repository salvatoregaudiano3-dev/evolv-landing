# Avatar V7.1 — validazione della pipeline completa (non produzione)

Branch: `claude/evolv-avatar-v7-production`. Branch sperimentale del motore: `claude/evolv-avatar-engine-v71-exp`.
Codice in `scripts/avatar/v7/`. Tavole, QA e report in `scripts/avatar/reports/v71/`.
La produzione massiva **non** è stata avviata: serve l'approvazione.

## Esito per fase

| Fase | Stato | Sintesi |
|---|---|---|
| 1 Identità | superata | Testa del master con pixel esatti, collo rigenerato da klein in una banda. NCC sul viso intero 0,996 (V6 0,956, V7 0,895). Nessun taglio orizzontale. |
| 2 32 basi | superata con review | QA V6 a soglie invariate: **21 pass, 11 review, 0 fail**. Revisione visiva su nero, grigio e bianco. |
| 3 Modulare | **parziale** | Capigliature, colori capelli, occhi, barbe, capi e accessori funzionano singolarmente. **Toni pelle non validati.** Restano difetti nelle combinazioni (sotto). |
| 4 Motore | superata su copia sperimentale | Import: 0 errori. 2000 cambi senza errori, p95 24 ms. Budget di memoria rispettati, nessuna perdita. Testa della vista intera da rivedere (sotto). |
| 5 Anteprima | superata con 2 eccezioni | Test iPhone 13: 47/49. I 2 fail riguardano il cambio colore occhi in vista intera: solo circa 25 px sullo schermo. |
| 6 Batch | superata | Ripresa testata con interruzione reale, rigenerazione selettiva, manifest automatico, stima da misure reali. |

## Fase 1–2: cosa è cambiato rispetto al primo passaggio (0/32 → 21/11/0)

- **`skin_v71.py`**: riporta il colore della pelle del corpo klein a quello del master con le funzioni V6, senza modificarle (skin_match, chroma_to_model, level_legs, keep_skin_median). Il corpo klein era più chiaro del volto di 8–12 L*.
- **Maschera di edit V7.1 per la QA**: seamDE e seamLine sono misurati dove il taglio V7.1 si trova davvero. La maschera V6 resta salvata in `gen/*_soft_v6.npy`. Le soglie non sono cambiate.
  - [Probabile] Questa scelta pesa sul risultato: con la maschera V6, seamLine misurava il bordo della vecchia pittura V6, che nella V7.1 cade dentro il volto del master.
- **Difetti visivi che la QA non vedeva**, corretti:
  - ombre a terra e sfondo grigio tra braccio e busto rimasti nella figura;
  - gradino di colore sugli avambracci di m very-full: la maschera indumento V6 aveva maniche più lunghe, ora la maschera è ricavata dall'immagine;
  - cunei della mascella del render klein ai lati del collo femminile: la testa klein è 1,12–1,15× il master, ora c'è un raccordo rettilineo mascella–collo.
- **Rigenerate** (nuovo seme, orchestratore): f_full_slim (3 tentativi), f_full_very-slim, m_full_very-full (tatuaggi).

## Fase 3: campione modulare (corporatura medium)

| Elemento | Uomo | Donna |
|---|---|---|
| Capigliature | 3 | 3 |
| Colori capelli | 3 (base, castano, miele) | 3 |
| Occhi | base + verdi + azzurri | base + verdi + azzurri |
| Magliette | nera, bianca, oliva | nera, bianca, oliva |
| Pantaloni | jeans, joggers | jeans, joggers |
| Scarpe | 2 | 2 |
| Accessori | occhiali, orologio | occhiali, orologio |
| Barba | 2 | — |
| Toni pelle | 3 (base, chiaro, scuro) | 3 (base, chiaro, scuro) |

Toni pelle: dichiarati **non validati**.

Correzioni ai layer:
- nessuna pelle "ri-illuminata" nei layer dei capi, che creava un gradino sul collo;
- bordi ritagliati sul grigio noto, con lo sfondo tolto dai pixel semitrasparenti;
- ombre di klein rimosse;
- occhiali forati sull'iride: prima nascondevano il colore degli occhi.

Difetti residui:
- **Toni pelle**: la LUT appresa dal render klein prevede male la pelle non usata per l'addestramento. ΔE di validazione: uomo chiaro 12,4, uomo scuro 7,7–8,9, donna 5,9–6,8. Sul tono scuro restano macchie ai bordi dei layer barba e capelli.
  - [Probabile] Serve un altro metodo: render per tono con innesto della testa ritonalizzata, oppure un modello commerciale. Da decidere prima della produzione.
- **Combinazioni**: una maglietta nuova più corta lascia visibile una fascia della maglietta nera della base sopra i pantaloni nuovi. Gli edit sono indipendenti per slot.
- **Busti femminili**: ombre grigie residue accanto alle spalle con le magliette nuove. Un tratto nero sul collo arriva dai layer capelli.
- **Occhiali**: riflessi delle lenti disegnati da klein; la pelle sotto la lente è leggermente diversa.
- **Collanina** aggiunta da klein su 3 busti maschili.
- **Capi e acconciature** esistono solo sulla corporatura medium: le altre 7 corporature non sono state generate.

## Fase 4: motore (copia sperimentale, evolv-app non toccata)

Il kit di Sonnet ha importato i 32 asset reali:
- 30 opzioni mappate;
- 4 ricolorazioni di `hair_a` saltate: non hanno un id nel catalogo;
- validatore: 0 errori, 86 avvisi `[anchor]`;
- tempo di import: 583 s.

Memoria per look, decodificata in full tier:

| Vista | Uomo | Donna | Budget |
|---|---|---|---|
| Busto | 5,9–9,3 MB | 5,8–8,5 MB | 16 MB |
| Intera | 7,0–11,5 MB | 5,9–9,2 MB | 21 MB |

Soak Node, 2000 cambi:
- 0 errori;
- p95 24 ms;
- RSS massimo 391 MB, con pendenza negativa (nessuna perdita).

Il "looks with missing" del soak è atteso: i layer esistono solo sulla corporatura medium.

Rendering rispetto al compositore di riferimento:
- busti: scarto massimo 4,4;
- figure intere: media 0,18, massimo 86 sui bordi dei capelli (ricampionamento).

**Aperto**: nella vista intera la testa del motore differisce dalla base (testa p99 77–83). Il motore la ricava dal busto con un'affine. Proposta del kit: ritagliarla dalla base intera stessa.

## Fase 6: produzione futura

`produce_v71.py`:
- ripresa per hash in `state.json`, testata con un'interruzione reale: 12 → 11 job in sospeso;
- l'embedding dei prompt resta in cache;
- un solo caricamento del modello;
- QA automatica;
- rigenerazione dei fail con semi nuovi, scarti conservati in `gen/rejected/`;
- `--force` per gli scarti della revisione visiva;
- manifest `assets.json` e stima automatici.

Picco di memoria 11,2 GB.

Tempi misurati su CPU a 4 core: 4,8 min per base intera, 3,8 per busto, 3,6 per edit. **Catalogo da 850 immagini ≈ 66 h** su questa macchina, con il 30 % di rigenerazioni.

Licenze: vedi `scripts/avatar/v7/LICENSES_V71.md`, con codice, pesi, asset e dataset separati.
- Pesi klein 4B: Apache-2.0, verificata sulla scheda del modello.
- Codificatore Qwen3: Apache-2.0.
- Nessun dataset usato da noi; i dati di addestramento di klein non sono dichiarati.

## Riprodurre

```
python v7/produce_v71.py --work W --v6 V6 --prev V7 [--force NOME]   # basi + QA + asset
python v7/layers_v71.py inputs|editspec|extract|colourspec|polish|tones --work W   # extract --only @ = solo corporature estreme
python v7/batch_v7.py W/edit_spec.json   # e W/colour_spec.json
python v7/compose_v71.py assets --work W
python v7/preview/build_preview_v71.py W/assets OUT --v6 V6/rgba --pack
```

## V7.1b — preparazione alla produzione (2026-12-13)

Anteprima aggiornata: https://claude.ai/artifact/7SZzipWcJ6zFTmcYcu57qU (versione 1797202339-500e). Test Playwright iPhone 13: 47/49; i 2 fail sono gli stessi di prima (toggle occhi in vista intera, 24–26 px).

- **Collanine:** rigenerati solo i 3 busti m (athletic, muscular, very-full), seed 1007. QA invariato: 21 pass, 11 review, 0 fail.
- **Toni pelle:** pesi per regioni. I capelli sono esclusi per geometria, le orecchie incluse, la croma ha un limite (p97). Toni applicati a tutte le 8 corporature (64 varianti). Validazione solo visiva.
- **Corporature estreme:** 36 edit klein per very-slim e very-full (top, pantaloni, scarpe, orologio; busto e intera). In totale 78 layer.
- **`polish`:** gira sempre dagli originali in `layers_orig/` e scrive `reports/v71b/polish_report.json`.
  - *Testa:* rimuove la pelle ridisegnata in capelli e occhiali, il cordino sotto il mento e le isole. Le lenti sono al 10 % di opacità.
  - *Capi:* tiene solo il capo. Elimina i bracci-fantasma, il grigio dello sfondo e il contorno dei pantaloncini.
  - *Copertura del nero base:* copre la maglia nera della base ai fianchi, alla scollatura e all'orlo. All'orlo non copre più del 4 % del capo: maglia e pantaloncini della base sono un'unica area nera.
- **RC3:** ramo `integration/rc3-avatar-v6`, copia in sola lettura. Report in `reports/v71b/rc3_compat.json`.
  - *Basi:* 32/32 look pianificati, 0 errori.
  - *Layer:* parziali. Mancano le estensioni motore 3afd0cf e 2b97cba e le voci di catalogo per white e jeans. Il controllo layer è stato eseguito prima dell'ultimo polish.

**Difetti residui (visibili):**
- strisce sottili grigie o nere ai fianchi delle magliette bianche (very-slim e very-full);
- anello di pelle di tono diverso al bordo delle maniche (f very-full);
- traccia di nero della base dietro il collo nel busto f very-full;
- macchia chiara sul collo della base busto f very-full;
- alone chiaro attaccatura bob (f hair_c);
- linea fronte m hair_c;
- busti tagliati a 1300 px in RC3 (inquadratura V6).

Tavole: `reports/v71b/builds_layers_full.jpg`, `builds_layers_wbust.jpg`. Produzione delle 850 immagini **non avviata**.
