# Prompt di integrazione per la sessione dell'app (evolv-app)

Da incollare nella sessione che sviluppa `salvatoregaudiano3-dev/evolv-app`.

---

**Avatar per la Release Candidate: motore a `5e83b76` + kit di integrazione**

Motore in `salvatoregaudiano3-dev/evolv-landing`, ramo `claude/evolv-avatar-engine-bust1536`. Commit da importare:
**`5e83b76`** (V6: cornice del busto con la linea del petto `chestY`, attiva solo se il manifest la dichiara;
i commit successivi toccano solo il kit e gli script di verifica, non ciò che l'import copia).
Istruzioni complete, numeri e limiti: `integration/evolv-app/README.md`, sezione "Istruzioni per la Release Candidate".

Procedura (rieseguita il 2026-12-12 su una copia di `integration/redesign-v2` @ `f20edca`, tutto verde salvo il noto timeout qui sotto):

```
git switch -c <ramo RC> origin/integration/redesign-v2
node packages/avatar-engine/scripts/import-engine.mjs --from <checkout di evolv-landing> --ref 5e83b76
git apply <evolv-landing>/integration/evolv-app/app-patch.diff
node apps/mobile/scripts/gen-avatar-assets.cjs
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

Risultati attesi: import 84 file; avatar-engine typecheck ok, 151 passati / 7 saltati (se `tests/vendor.test.ts` va in
timeout su una macchina carica: `npx vitest run --dir tests --no-file-parallelism`); mobile tsc ok, 61/61; 56 asset.

Cosa fare:
1. Sostituire le righe di opzioni di `AvatarEditor.tsx` con `AvatarEditorV4` (`engine={avatarEngine}`,
   `showPlanned={SHOW_PLANNED_AVATAR_OPTIONS}`, `onChange={(next) => customizer.apply(next)}`). Nessuna opzione che non
   cambia il disegno va mostrata come scelta.
2. Animazioni solo dal Motion System: lo stage dell'avatar dentro `<Breathing>` di `@/motion`, `breathLift` a 0 (mai
   guidato da un timer); `AvatarLayers` fa già il crossfade con `timing()` / `duration.exit`; `crossfadeMs={0}` con
   Reduce motion. Nessun blink finché non c'è arte "occhi chiusi" e un token approvato.
3. Provare su **iPhone e Android reali** (Hermes, Metro): tile ≥ 44 pt, memoria, crossfade. Finché non lo fate, tutto il
   lato schermo resta implemented-untested.
4. Corporature: 8 per genere, salvate e ricaricate da `customizer-state` (vecchi id migrati e riscritti al salvataggio).
   I corpi V5/V6 **non** entrano nella RC: sono immagini di validazione (QA della rifinitura V6: 18 pass / 11 review /
   3 fail). Arriveranno con un manifest della pipeline con stato `ok` (vista busto con `chestY` 1300, un'affine `head`
   per ogni corpo della figura intera); non copiare immagini a mano. Con `chestY` la cornice del busto finisce sulla
   linea del petto e la testa scende di 128 / 83 px di tela (uomo / donna): da guardare su dispositivo prima di
   pubblicarla (README, sezione "V6").
5. Skia è facoltativo: `AvatarLayersSkia.tsx` e `avatar-memory.ts` compilano contro i tipi di Skia 2.14.0, ma Skia 2.x
   richiede Reanimated ≥ 4 + worklets e una dev build. Se lo adottate, usare la cache di `avatar-memory.ts` al posto di
   `useImage` per livello e il tier md nell'editor sui telefoni `low` (48 MB).

Regole: non modificare `vendor/` a mano (solo `import-engine.mjs`); se un commit successivo della landing tocca
`src/avatar-engine/**`, `public/avatar/raster/**` o `tests/avatar-engine.test.ts`, rifare la procedura.
