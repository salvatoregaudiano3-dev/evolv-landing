# EVOLV — MASTER PROGRESS

_Ultimo aggiornamento: 2026-12-08 · Landing: v0.1 sospesa (solo manutenzione) · Focus: EVOLV Avatar Engine per l'app_

## Stato generale
| Area | Stato |
|---|---|
| Landing page v0.1 (15 sezioni) | ✅ Implementata |
| Brand (logo vettoriale, palette, Manrope) | ✅ Implementato · logo tracciato da raster, serve master SVG |
| Avatar personalizzabile | 🟡 **v0.3 (branch `claude/evolv-avatar-25d-v03`)**: motore 2.5D vettoriale modulare (uomo/donna, 13 categorie, respiro + blink), salvataggio locale, import/export JSON · qualità da prototipo, mancano asset illustrati e viste laterali (vedi `AVATAR_ENGINE.md`, `AVATAR_ASSET_MANIFEST.md`) · v0.2 Rocketbox 3D conservata su `claude/evolv-avatar-v02` (non approvata) |
| Waitlist | 🟡 Codice + migrazione pronti · Supabase **non** attivato (API risponde 503 onesto) |
| Test (lint, typecheck, unit, API, interazione, visual responsive) | ✅ Tutti verdi |
| Repository GitHub `evolv-landing` | ✅ privato, branch `main`, cronologia completa (push senza force) |
| Vercel | ✅ progetto `evolv-landing` collegato al repo, deploy automatico a ogni push, protetto da Vercel Authentication |
| Lancio commerciale | ⛔ Non previsto in questa fase |

## Sezioni implementate
1. Intro animata del logo (once-per-session, skippabile, reduced-motion safe)
2. Hero cinematografica (reveal, maschera tipografica, zoom/parallax allo scroll)
3. Personalizzazione avatar: capelli, colore capelli, volto, occhi, barba, carnagione, corporatura, outfit + colore, accessori; camera close-up ↔ figura intera
4. Film di presentazione (concept reel animato in codice; pronto per `<video>` reale)
5. Attività reali → XP (HUD sticky, barra XP scrubbata, level-up)
6. Timeline evoluzione (Day 1 → 365; orizzontale pinned su desktop, verticale su mobile)
7. Mockup iPhone (Today, Progress radar, Nutrition) stile dashboard premium
8. Sei aree: abitudini, alimentazione, allenamento, lettura, studio, obiettivi
9. Future Self AI Coach (conversazione scriptata, etichettata)
10. Apple Health (integrazione **pianificata**, disclaimer marchio)
11. Widget e notifiche motivazionali
12. Mondo virtuale personalizzabile (3 ambienti, parallax)
13. Filosofia del brand (word reveal)
14. Waitlist (validazione, consenso, honeypot, Supabase-ready)
15. FAQ + footer

## Principi di onestà applicati
- Ogni dato nelle UI è etichettato "sample data" / "concept".
- Nessuna recensione, numero di iscritti, prezzo o data di lancio inventati.
- La waitlist non simula il salvataggio se Supabase non è configurato.
- `robots: noindex` finché il progetto è pre-lancio.

## v0.3 — livelli raster (dicembre 2026)
- Master AI uomo e donna integrate nel configuratore (modalità Illustrated, busto e volto). Motore riallineato alle ancore misurate. Verifica e correzioni in `AVATAR_AI_ASSET_LIST.md` §8.
- Prossimo passo: 1 variante di prova (capelli uomo), poi lo script di estrazione per differenza, poi le altre immagini.

## 2026-12-06 — Cambio di priorità: Avatar System per l'app EVOLV
Sviluppo grafico e funzionale della landing **sospeso**: resta utilizzabile (61/61 test d'interazione). Il motore avatar
del branch `claude/evolv-avatar-25d-v03` diventa il modulo da integrare nell'app React Native/Expo (`evolv-app`, sessione Fable).

| Area | Stato | Verifica |
|---|---|---|
| Ottimizzazione raster (livelli ritagliati lossless, tier md/full) | ✅ | 14 combinazioni × 2 viewport identiche alla baseline (desktop 0/255, iPhone max 6–7/255, media 0) |
| Memoria studio (immagini decodificate trattenute) | ✅ pubblico · 🟡 dev | sessione 1.000 azioni: pubblico stabile (cc 31 MB vs 482 MB baseline); dev "opzioni" +0,55 MB/100 azioni |
| Motore indicizzato, manifest v3 (viste, blink, split per genere, `assetVersion` + hash) | ✅ | 92 test unitari; pipeline riproducibile byte per byte; 17 test Python |
| Schema asset, compatibilità/occlusioni, caricamento progressivo, validatore CI | ✅ | fuzz 10.000 configurazioni: 0 eccezioni (QA indipendente) |
| Import in blocco (`import_batch.py`) con staging dei tipi non ancora estraibili | ✅ | import, staging, rifiuti, idempotenza, rollback verificati |
| Evoluzione del personaggio (5 stadi = `AVATAR_STAGES` dell'app) e transizioni | ✅ codice · ⛔ immagini | nessun cambio automatico del corpo (test); pose/ambienti in attesa di asset |
| Adapter v04 per `AvatarEnginePort` dell'app + stato di personalizzazione | ✅ | conformità dell'app 26/26 su copia di evolv-app 5105071, motore 74d55a9 |
| Renderer React Native / Skia | 🟡 implemented-untested | solo typecheck: **nessun test su dispositivo o simulatore** |
| Figura intera, toni di pelle, corporature, inferiore/scarpe/accessori | ⛔ bloccati da immagini | lista: `AVATAR_ASSET_PRODUCTION_LIST.md` (P0 = 13 immagini) |

Pacchetto per Fable: `integration/evolv-app/` (README, `FABLE_PROMPT.md`, `app-patch.diff`). Il repository dell'app non è stato modificato.

Aperti: rendering nativo non verificato; risoluzione Metro/Expo di `vendor/` non verificata; f `top:tank` needs-fix;
memoria in modalità dev; la timeline della landing mostra la corporatura che passa da "lean" a "strong" (contraddice la
regola "nessuna trasformazione fisica automatica": landing sospesa, da decidere); nessuna verifica su iPhone/Safari reali.

## 2026-12-07 — Avatar Studio V4 (branch `claude/evolv-avatar-25d-v03`)

| Area | Stato | Dove |
|---|---|---|
| Editor web V4 guidato solo da `editorModel`, con miniature (tile del manifest o ritagli sulla master) | ✅ verificato nel browser | `Customizer.tsx`, `cropThumb.ts`, `studioEngine.ts` |
| Opzioni funzionanti (busto) | uomo 15 (occhi 8, capelli 2, barba 2, top 3), donna 8 (occhi 8) | `tests/avatar-editor-v4.mjs`: ogni opzione cambia lo stage; 135 + 129 pianificate disattivate |
| Colore occhi derivato (7 per genere + master) | ✅ pubblicato | manifest `derived`, `AVATAR_COLOUR.md` |
| Occhi/naso/labbra separati | ❌ misurato e respinto (giunzione visibile, ΔE fino a 11,4) → preset volto | `reports/face_split/verdict.json` |
| Pipeline asset: allineamento, maschere, staging degli id dello studio | ✅ pytest verde | `AVATAR_PIPELINE.md` |
| Kit RN: `editorExtension()`, occhi derivati nell'adapter, `AvatarEditorV4.tsx` | conformità verde su copia dell'app; **rendering nativo non verificato** | `integration/evolv-app/` |
| Vista Full, blink, toni pelle, preset volto, capi/acconciature femminili | ⛔ servono immagini | `AVATAR_CHATGPT_BRIEF.md` (primo lotto di 8), `AVATAR_ASSET_PRODUCTION_LIST.md` |

Testo della landing corretto: elenca solo le opzioni funzionanti e non promette più il battito di ciglia.

## 2026-12-07 — Piano V5: personalizzazione inclusiva (solo piano, nessun asset nuovo)

- Corporature portate a priorità 1: 8 per genere, discrete. Regolazione graduale solo dopo il test T6. Piano: `AVATAR_INCLUSIVE_PLAN.md`.
- Riduzioni:
  - base minima con capi additivi (i capi non si moltiplicano per tono);
  - testa a risoluzione busto riusata in tutte le viste e corporature;
  - teste con capelli corti;
  - trasferimento di tono e colore capelli da un riferimento [ipotesi, T1/T2/T5];
  - capi deformati tra corporature vicine [ipotesi, T3].
- Conteggi: lancio ricco ≈ 366, catalogo completo ≈ 625 se i test passano, ≈ 2.000 se falliscono.
- Lista di produzione riscritta (V5, prompt esatti). Brief del lotto 1 al posto di quello da 8 immagini, sospeso.
- Timeline della landing: rimosso il passaggio di corporatura `lean`→`strong` legato ai livelli.
- Modifiche E1–E8 al motore e alla pipeline: pianificate, non eseguite. E1 (figura intera 2:3) è da fare prima di importare il lotto 1.

## 2026-12-07 — V5: infrastruttura e lotto di validazione (nessuna immagine reale ancora)

- **Fatto e verificato con dati sintetici:**
  - E1 (figura intera 2:3 → 1:2 senza deformare, scontorno dello sfondo piatto);
  - testa e corpo indipendenti nel manifest, nel motore e nella pipeline (`AVATAR_V5_CONTRACT.md`);
  - capi e capelli come livelli modulari per corporatura e gruppo testa;
  - 8 corporature, migrazione degli id legacy, p08 "Full";
  - laboratorio T1–T6 (`scripts/avatar/v5_lab.py`, soglie in `v5_thresholds.json`), promozione solo con lotto reale.
- **Retrocompatibilità:** senza dati V5 il manifest e la composizione restano identici a V4 (test di identità). Le master originali non sono state toccate.
- **Sicurezza dello studio pubblico:** gli asset `experimental` non compaiono; una figura intera nata solo da basi V5 resta chiusa finché un corpo non è promosso; le parti per corporatura V5 non si disegnano mai sulla master V4.
- **Prova di integrazione:** lotto sintetico (maschio) → importer → `v5.py process` → `build_parts.py` → `validate.py` (0 errori) → motore TS. Pubblico: invariato. Laboratorio: busto e figura intera composti con l'affine della testa.
- **Non verificato:** T1–T6 sulle immagini reali, rendering React Native / Skia su dispositivo, `app-patch.diff` del kit (non rigenerato).
- **Lotto di validazione:** 53 immagini in 4 ondate con cancello G1: `AVATAR_V5_LAB_BRIEF.md`, prompt in `AVATAR_V5_LAB_PROMPTS.md`.

## 2026-12-07 — Generazione locale gratuita (alternativa a ChatGPT)

- ChatGPT non rispetta le master. Alternativa provata: inpainting SDXL **solo dentro una maschera**, con i pixel originali reincollati fuori (identici bit per bit), più deformazione TPS per la corporatura. Strumento `scripts/avatar/localgen.py`, documento `AVATAR_LOCAL_GENERATION.md`.
- Esiti: canotta, corporatura esile e robusta riuscite sul busto; solo prompt per la corporatura **fallito**; plus-size "morbido" non ancora raggiunto; figura intera e Mac non provati.

## 2026-12-07 — Pilota V2: notebook GPU gratuita + valutazione MPFB2

- **Notebook autonomo:** `kaggle/evolv_avatar_pilot.ipynb`, con codice e master incorporati, generato da `build_kaggle_notebook.py`. Fa:
  - installazione;
  - download dei modelli a revisione fissata;
  - 8 asset × 3 varianti;
  - checkpoint con impronta dei parametri e ripresa;
  - controlli automatici (identità bit per bit, geometria, carnagione, trasparenza);
  - selezione con fogli di confronto e scelta manuale;
  - ZIP per `import_batch.py`.

  Guida: `AVATAR_KAGGLE_PILOT.md`.
- **Collaudo:** notebook intero su CPU in modalità ridotta (3 passi, 16 varianti).
  - Identità bit per bit: 16/16.
  - ZIP importabile: 8/8 con `import_batch.py --dry-run`.
  - Ripresa dopo la morte del kernel: provata.
  - I controlli non vedono gli artefatti locali: i fogli vanno guardati a vista.
  - **Mai eseguito su Kaggle**, perché da qui non è raggiungibile.
- **MPFB2:** prova reale riuscita (Blender senza schermo, 10 corpi, mappe di profondità, normali e sagoma, circa 8 s per corpo). Il plus-size morbido è credibile. Collo e spalle vanno allineati alla master maschile. ControlNet non ancora provata.
- **Licenze:** i termini di Kaggle gratuito risultano limitare l'uso a scopi personali e non commerciali [Probabile, da verificare sul sito]. I pesi BiRefNet sono in zona grigia (dataset DIS5K). Tutto il resto è compatibile con l'uso commerciale.

## 2026-12-07 — Pilota V3: geometria MPFB2 + SDXL sulle master (validazione)

Documento: `AVATAR_PILOT_V3.md`. Fogli: `scripts/avatar/reports/pilot_v3/`. Codice: `scripts/avatar/pilot_v3.py`, `hybrid.py`, `mpfb/calibrate.py`, `mpfb/export_guides.py`; guide in `art/avatar/guides/`.

- **Nessuna immagine pronta per la produzione.** Controlli automatici: 0 superate, 2 da rivedere, 22 bocciate su 24, soprattutto per la cucitura testa-collo.
- **Corporature:** 16 corpi MPFB2 tarati sul catalogo V5 (75 % delle misure entro ±2 %). A figura intera si distinguono; **nel busto no**, perché la tela 1024 px taglia spalle e petto di tutte. Serve una tua decisione sul contratto del busto.
- **ControlNet** depth SDXL (due modelli) provata in A/B: peggiora il risultato, spenta. La geometria MPFB2 entra con una "partenza a colori".
- **Identità:** viso identico alla master in tutte le 24 prove.
- **Figure intere:** sfondo e alfa risolti nel secondo giro; restano dettagli di abbigliamento e collo.
- **Controlli artefatti:** ricalibrati (`blotchPct` relativo alla master, nuovo `seamLine`), provati con difetti iniettati.
- **Alfa:** chiave grigia nostra al posto di BiRefNet; MediaPipe (Apache-2.0) come riserva.
- **Kaggle e Colab: non approvati** (fonti ufficiali irraggiungibili da qui).
- **Composizione modulare:** con il trasferimento dei capi tra corporature, il catalogo passerebbe da ≈ 625 a ≈ 470 [ipotesi, non provato su figura intera].

## 2026-12-07 — Rifinitura corporature V4 (validazione)

Documento: `AVATAR_BODY_V4.md`. Fogli: `scripts/avatar/reports/body_v4/`. Guide: `art/avatar/guides_v4/` (busto 1536×1536). Codice: `scripts/avatar/pilot_v4.py`, `mpfb/calibrate.py`, `mpfb/builds_sheet.py`, `mpfb/builds_targets_v4.json`.

- **Corporature:**
  - taratura su 9 misure (anche braccio, coscia, polpaccio, collo e statura): 12 su 14 entro ±3 %;
  - altezza uguale per tutte;
  - 3 dei 4 scarti V3 risolti;
  - very-full con il collo ancora largo.
- **Differenziazione:** il lato magro si separa di più, ma slim↔medium resta all'8–9 %. Muscular↔stocky al 6 %, senza la differenza di altezza.
- **Tela del busto 1536×1536:** le corporature si vedono nel busto. Il motore va adattato in 5 punti (inquadratura, costanti, riquadro degli occhi, script, test); +50 % di memoria per livello. Le master vanno rigenerate sotto la mascella, non solo allargate.
- **Avatar di prova (20, 25 passi):**
  - uomo: corporature distinte anche vestite;
  - donna: 6 su 8 con le braccia dietro la schiena e strisce chiare ai fianchi;
  - controlli: 0 superati, 3 da rivedere, 17 bocciati;
  - identità del volto intatta in 20 su 20.
- **Da decidere:** sagome, aggiornamento di `catalog.ts`, ramo motore per la tela larga. Prima di produrre serve un giro sulle figure femminili.

## 2026-12-08 — Corpo e motore V5 (validazione, non produzione)

Documento: `AVATAR_BODY_V5.md`. Tavole e QA: `scripts/avatar/reports/body_v5/`. Codice: `scripts/avatar/pilot_v5.py`, `qa_v5.py`, `build_selector_preview.py`. Anteprima del selettore (privata, iPhone): https://claude.ai/artifact/F5Nm3MkeDEJk8MDpZS19q8

- **Corporature:**
  - 12 su 14 misure entro ±3 %;
  - `catalog.ts` BUILDS dai rapporti validati (corretto lo scambio "full" con le labbra);
  - uomo slim↔medium meno distinti che in V4 (5 %, review).
- **Immagini (16 figure intere + 16 busti 1536):** QA 4 superati, 11 da rivedere, 17 bocciati; soglie invariate.
  - Risolti: mani e braccia visibili 16/16, niente strisce sui fianchi, stesso abbigliamento nero, volto identico 32/32, busti larghi quanto la corporatura.
  - Restano: avambracci incrociati in 3 busti; uomo molto snello poco snello; tatuaggio sull'uomo molto pieno; chiazze sulle gambe di 3 donne; falsi positivi del rilevatore accessori; collo stretto nei busti molto pieni.
- **Kit evolv-app:** su `claude/evolv-avatar-engine-bust1536` @ 96f5cd2 (BUILDS V5). Test del motore e dell'app verdi sulla copia di prova; nessun test su dispositivo. evolv-app non modificato.
- **Produzione massiva:** non avviata.

## 2026-12-12 — Avatar V6: quality gate (validazione, non produzione)
- Dettagli in `AVATAR_BODY_V6.md`; materiale in `scripts/avatar/reports/body_v6/`.
- **QA (soglie invariate):** 19 pass, 13 review, 0 fail. In V5, con le regole V6: 5 / 12 / 15.
- **Revisione visiva:** 14/32 usabili, tutti busti; 18 da rivedere. L'obiettivo 32/32 **non** è raggiunto.
- **Difetti aperti:**
  - collo e mascella delle figure intere, visibili su fondo chiaro;
  - ginocchia degli uomini;
  - tutina di f very-full;
  - macchia arancione sui busti f full e very-full.
- **Correzioni fatte:**
  - busti tagliati a mezzo petto;
  - corporature 14/14 distinte;
  - tatuaggio rimosso;
  - bande sulle gambe femminili;
  - anello chiaro attorno ai capelli.
- **Motore:** chestY opzionale (5e83b76), 142/142 test; kit aggiornato (50eeabf).
- **Prossimo passo:** inpainting locale su GPU. Su questa macchina SDXL richiede ~80 min per immagine.

## 2026-12-12 — Avatar V7: nuova pipeline (validazione, non produzione)
- **Branch:** `claude/evolv-avatar-v7-production`.
- **Documentazione:** dettagli in `AVATAR_V7_PRODUCTION.md`; licenze in `scripts/avatar/v7/RESEARCH_V7.md`; campioni in `scripts/avatar/reports/v7/`.
- **Pipeline:**
  - guida MPFB2 (layout V6);
  - FLUX.2 klein 4B (Apache-2.0) con riferimenti multipli, in un'unica passata;
  - core lock del volto;
  - key e registrazione sul canvas V6;
  - livelli da edit-diff.
- **Risultati:**
  - collo continuo e ginocchia naturali sui 3 campioni interi;
  - 1 cambio outfit e 1 cambio capelli riusciti.
- **Tempi:** ~3,5 min per immagine su CPU (V6: ~80 min). Costo 0 €.
- **Aperto:**
  - forma del volto nel busto maschile;
  - posa della f medium (IoU 0,81);
  - QA V6 non ancora eseguita sulle V7;
  - busti non registrati;
  - tempi su Mac non misurati.
- **Prossimo passo:** gate identità con 16 busti, poi base neutra. Nessuna produzione massiva avviata.

## 2026-12-13 — Avatar V7.1: validazione della pipeline completa (non produzione)
- **Documentazione:** dettagli in `AVATAR_V71.md`; tavole, QA e report in `scripts/avatar/reports/v71/`; motore sperimentale su `claude/evolv-avatar-engine-v71-exp`.
- **Identità:** testa del master con pixel esatti e collo rigenerato da klein; NCC del viso 0,996.
- **32 basi:** QA V6 a soglie invariate: 21 pass, 11 review, 0 fail. Revisione visiva su 3 sfondi.
- **Modulare:** campione completo per uomo e donna; toni pelle **non validati**; difetti nelle combinazioni dichiarati.
- **Motore (copia sperimentale):** import con 0 errori; 2000 cambi senza errori; memoria entro i budget. Resta aperta la testa della vista intera.
- **Anteprima iPhone:** 47/49 test.
- **Batch:** ripresa verificata; stima di 66 h per 850 immagini su CPU.
- **Prossimo passo:** decidere il metodo per i toni pelle, poi l'approvazione della produzione massiva (non avviata).

- Anteprima interattiva V7.1 pubblicata: https://claude.ai/artifact/7SZzipWcJ6zFTmcYcu57qU (immagini in 10 bundle JSON; Playwright iPhone 13: 47/49, i 2 fail sono i toggle occhi in vista intera, 24–26 px < soglia 30).
- Produzione massiva NON avviata: in attesa di approvazione.

## 2026-12-13 — Avatar V7.1b: pipeline pronta alla produzione (con difetti residui dichiarati)
- **Dettagli:** sezione V7.1b in `AVATAR_V71.md`; report in `scripts/avatar/reports/v71b/`.
- **Collanine:** 3 busti rigenerati; QA 21/11/0.
- **Toni pelle:** su tutte le 8 corporature.
- **Corporature estreme:** layer per very-slim e very-full (36 edit).
- **`polish`:** pulizia automatica di aloni, capelli e occhiali, e copertura del nero della base.
- **Anteprima:** aggiornata (47/49 test).
- **RC3:**
  - basi compatibili (32/32);
  - layer parziali, servono le estensioni motore del ramo sperimentale.
- **Difetti residui:** strisce ai fianchi delle magliette bianche; anelli di pelle alle maniche (f very-full); nero dietro il collo (busto f very-full).
- Produzione massiva NON avviata: in attesa di approvazione.

## 2026-12-13 — Avatar V7.1c: pulizia finale interrotta; cambio di strategia
- **Interrotta su richiesta.** Nessuna nuova generazione né test eseguiti.
- **Lavoro avviato:** passaggio `seam_fix` in `scripts/avatar/v7/skin_v71.py` per gli 11 REVIEW (9 per cucitura testa-collo o collo, 2 per braccia/mani rispetto alla posa della guida V6).
  - È disattivato di default (`--seam-fix`) e non è validato.
  - Un run parziale aveva riscritto 4 basi: ripristinate dal backup. Basi V7.1 identiche alla versione validata (QA 21/11/0).
- **Lavoro V7.1 conservato integralmente:**
  - ramo `claude/evolv-avatar-v7-production`;
  - motore sperimentale su `claude/evolv-avatar-engine-v71-exp`;
  - anteprima https://claude.ai/artifact/7SZzipWcJ6zFTmcYcu57qU.
- **Nuova strategia:** generazione degli avatar da fotografia personale. Produzione delle 850 immagini non avviata.

## Prossimi passi (priorità)
1. ✅ Repo GitHub + progetto Vercel collegati.
2. Verificare la landing su iPhone reale (Safari).
3. Creare progetto Supabase (free tier), applicare `supabase/migrations/*`, impostare `SUPABASE_URL` / `SUPABASE_ANON_KEY` su Vercel.
4. Produrre gli asset finali (vedi ASSET_REQUIREMENTS.md): render avatar full-body, GLB rigged, film.
5. Privacy policy + termini prima di raccogliere email reali.
6. Dominio definitivo e `robots` index solo al lancio.


## Personal AI Avatar v1 (2026-12-14)
Pivot: avatar da foto personale (FLUX.2 klein 4B edit). Prototipo su 6 identità sintetiche, preview onboarding pubblicata, pack RC3 testato in copia isolata (0 errori). Dettagli: `PERSONAL_AVATAR_V1.md`. Nessuna integrazione, nessun merge.

## Personal AI Avatar V1 — pacchetto di integrazione (2026-12-14)
Stile ed esperienza approvati. Pacchetto in `integration/personal-avatar/` con istruzioni per l'agente implementatore. Generazione commerciale OFF. Nessuna modifica a evolv-app, nessun merge.
