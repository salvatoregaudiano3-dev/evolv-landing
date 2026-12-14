# EVOLV — Personal AI Avatar v1 (prototipo)

Branch `claude/evolv-personal-ai-avatar-v1`. V7.1 archiviato in `claude/evolv-avatar-v71-assets` (orfano) e
`claude/evolv-avatar-v7-production`. Nessuna integrazione in evolv-app, nessun merge su main.

## Pipeline (`scripts/avatar/personal/`)
1. `personal_avatar.py check FOTO` — controllo qualità: risoluzione, un solo viso (YuNet, MIT), dimensione,
   nitidezza (varianza Laplaciano), luce, viso tagliato, frontalità.
2. `prepare --consent` — senza consenso esplicito si ferma. EXIF ruotato, ritaglio sul viso, immagine
   ricostruita da pixel (nessun metadato), `record.json` con consenso e scopo.
3. `spec --stage bust|full` + `scripts/avatar/v7/batch_v7.py` — FLUX.2 klein 4B (Apache-2.0) in edit:
   foto → busto 1024²; busto → figura intera 768×1536 (corporatura neutra, o quella dichiarata dall'utente).
   Sfondo chroma verde, maglietta/pantaloncini/sneaker neri.
4. `finish` — scontorno (dominanza del verde, unmix, despill) → PNG trasparenti; **cancella la foto**.
5. `delete` — rimuove tutto ciò che riguarda l'utente.
6. `rc3_personal_pack.py` (+ `--graft`) — registra il busto sul master RC3 (5 landmark) e innesta la testa nella
   figura intera, poi builder ufficiale RC3 (copia isolata).

## Misure (CPU 4 core, 15 GB) — `scripts/avatar/reports/personal_v1/`
| | valore |
|---|---|
| busto 1024² | 142–149 s |
| figura 768×1536 | 168–199 s |
| scontorno | ~7 s/utente |
| picco RAM | 11.2 GB |
| totale | ~5.5 min/utente |

Identità (SFace cos., soglia stessa persona 0.363): foto→busto 0.63–0.77; foto→testa figura 0.59–0.73;
busto→figura 0.84–0.92. Matrice incrociata: diagonale min 0.63, fuori diagonale max 0.50 (margine stretto).

RC3: pack 68 file, 0 errori, 32 look, max 5 MB decodificati/look. Raccordo testa/corpo: rmsGrey da 31/25 a 2.8/1.9
dopo l'innesto.

## Opzioni di esecuzione
| opzione | tempo/utente | costo/utente | note |
|---|---|---|---|
| locale CPU (misurato) | ~5.5 min | 0 € marginale | non adatto all'UX interattiva |
| server GPU | 10–30 s [ipotesi] | dipende da utilizzo GPU [ipotesi] | costo fisso anche a zero utenti |
| API FLUX.2 klein 4B | pochi s | ~$0.03 (2 immagini), ~$0.04 con rigenerazioni | foto esce dall'infrastruttura: serve DPA + no-training |
| on-device | — | — | ~16 GB di pesi bf16: non fattibile su iPhone oggi [Probabile] |

Pesi aperti ≠ inferenza gratuita. Prezzi: docs.bfl.ai/quick_start/pricing, openrouter.ai/black-forest-labs/flux.2-klein-4b,
developers.cloudflare.com/workers-ai/models/flux-2-klein-4b, fal.ai (da verificare, valori discordanti).

## Limiti noti
- Solo 6 identità sintetiche: nessuna foto reale testata.
- Margine d'identità stretto; un 2° render può essere meno somigliante → "Rigenera" necessario.
- Figura intera ricavata dal busto: corpo plausibile ma inventato (corporatura neutra).
- Dipendenza dallo sfondo verde: abiti/capelli verdi non supportati.
- RC3: il builder vuole 8 corporature × 2 sessi (riempite duplicando); capelli/barba del catalogo vanno disattivati;
  piccoli residui ai bordi laterali della testa (silhouette della figura più larga del busto).
- Produzione richiede GPU o API a pagamento (budget attuale 0 €).

## Pacchetto di integrazione (approvato V1, 2026-12-14)
`integration/personal-avatar/` — istruzioni `INTEGRATION.md`, contratto `PROVIDER_CONTRACT.md`, patch per 4 file RC3.
Motore dedicato (un'immagine per vista, nessuna corporatura duplicata, nessun innesto testa → niente aloni da
composizione), provider sostituibile (demo / disabled / remote), generazione asincrona con retry, timeout, limiti,
annullamento e cancellazione, modalità demo con i 6 avatar. Scontorno con chiave adattiva (verde/magenta/blu scelta
dalla foto), un-mix locale e despill a luminanza costante. Generazione AI commerciale disattivata (due lucchetti).
Risultati: `scripts/avatar/reports/personal_v1/integration/results.json`.
