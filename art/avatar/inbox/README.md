# Avatar inbox

Drop new ChatGPT variants here, then from the repository root:

    python3 -I scripts/avatar/import_batch.py --dry-run   # check names, sizes, catalogue ids: writes nothing
    python3 -I scripts/avatar/import_batch.py             # import the valid ones

Names: `{m|f}_{bust|full}_{hair|beard|top}_{catalogue id}.png|webp`, or `{m|f}_{view}_eyesclosed_{tag}.png|webp`
for the eyes-closed (blink) overlay. Same canvas as the master (1024 × 1536 for the bust), transparent background.
Optional sidecar `{same name}.json`: `{"part": "top-reveal", "opts": {...}, "hairLum": 80, "when": {...}}`.

Every name of `AVATAR_ASSET_PRODUCTION_LIST.md` can be dropped here as delivered. Kinds the pipeline cannot extract
yet — new masters (`{g}_full_master`, skin tones `{g}_bust_master_{tone}`), `bottom`, `shoes`, `acc`, `face`,
`hairback`, `~tucked` variants, parts of a view whose master is missing — are validated and **staged** losslessly in
`art/avatar/staging/<kind>/`, indexed in `art/avatar/staging/STAGED.json` with what blocks each one. Nothing is sorted
by hand; once the engine step for a kind exists, the staged files are imported from there.

Files here are ignored by git and never modified by the import; empty the folder once a batch is in.
Full specification: `AVATAR_AI_ASSET_LIST.md` §17.
