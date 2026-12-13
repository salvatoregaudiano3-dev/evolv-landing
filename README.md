# EVOLV Avatar V7.1 — archivio asset

Asset prodotti dalla pipeline V7.1 / V7.1b (catalogo modulare, abbandonato il 2026-12-13 a favore degli avatar da fotografia personale).
Codice e report: branch `claude/evolv-avatar-v7-production` (AVATAR_V71.md). Motore sperimentale: `claude/evolv-avatar-engine-v71-exp`.

- `v71/assets/` — manifest `assets.json`, 32 basi (2 sessi × 8 corporature × busto/intera), 78 layer, 64 varianti di tono.
- `v71/edits/` — output grezzi degli edit FLUX.2 klein 4B (Apache-2.0).
- `v71/layers_orig/` — layer estratti prima di `polish`.
- `v71/qa_work/qa/` — QA V6 per base (21 pass, 11 review, 0 fail).
- `v71/*.json` — spec di generazione, report di polish, toni, skin.
