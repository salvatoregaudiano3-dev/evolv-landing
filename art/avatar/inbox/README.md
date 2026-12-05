# Avatar inbox

Drop new ChatGPT variants here, then from the repository root:

    python3 -I scripts/avatar/import_batch.py --dry-run   # check names, sizes, catalogue ids: writes nothing
    python3 -I scripts/avatar/import_batch.py             # import the valid ones

Names: `{m|f}_{bust|full}_{hair|beard|top}_{catalogue id}.png|webp`, or `{m|f}_{view}_eyesclosed_{tag}.png|webp`
for the eyes-closed (blink) overlay. Same canvas as the master (1024 × 1536 for the bust), transparent background.
Optional sidecar `{same name}.json`: `{"part": "top-reveal", "opts": {...}, "hairLum": 80, "when": {...}}`.

Files here are ignored by git and never modified by the import; empty the folder once a batch is in.
Full specification: `AVATAR_AI_ASSET_LIST.md` §17.
