# Prompt di integrazione per la sessione Fable (evolv-app)

Da incollare nella sessione che sviluppa `salvatoregaudiano3-dev/evolv-app`.

---

**Avatar Studio V4 nell'app: editor onesto + colore occhi — incarico per il coordinatore / Agent 01**

Il motore avatar è stato aggiornato in `salvatoregaudiano3-dev/evolv-landing` (branch
`claude/evolv-avatar-engine-bust1536`: V4-D + V5 testa/corpo indipendenti + busto 1536 con cache di decodifica). Il commit
verificato per l'import è **`358b4a5`** (prima `68bee0e`, stessa patch; la patch V4 precedente usava `1f3001b`). L'app è già sull'adapter v04 (import
c28e168): questo kit si applica sopra `integration/redesign-v2` @ `f20edca`.

Problema da risolvere (test del proprietario su iPhone): troppe opzioni mostrano PLANNED e non cambiano nulla.
`features/entry/AvatarEditor.tsx` elenca le opzioni planned come contorni selezionabili.

Novità:
- **corporature con le proporzioni V5 calibrate**: `BUILDS` del catalogo porta i rapporti validati (12/14 misure entro
  ±3 %; restano fuori la spalla −11 % e la vita −9 % di `very-full` f e il collo di `very-full` +15 % m / +17,5 % f);
- **colore occhi realistico 8/8 per base**: 7 iridi derivate (manifest `derived`, solo l'iride ricolorata) + il
  marrone del master. L'adapter le registra come parti: diventano opzioni `illustrated` disegnate da `resolveLayers`;
- **estensione editor** `editorExtension(avatarEngine)` → `editor(config, view)`, `applyOption`, `colours`: il modello
  editor V4 del motore. Per ogni slot: `working` (ognuna cambia davvero il disegno, provato dal motore), `fixed`
  (l'unico look illustrato), `planned` (mai selezionabili, con gli asset che servono in `requires`). La porta v1 non
  cambia;
- **`AvatarEditorV4.tsx`** (implemented-untested): editor di riferimento guidato solo dal modello; tab solo per gli
  slot con opzioni funzionanti; tile ≥ 44 pt; le planned solo in un gruppo chiuso "Coming with new art" quando
  `showPlanned`, disabilitate;
- **respiro = sollevamento rigido** (`AvatarLayers` prop `breathLift`, niente scala: il viso non si deforma). Nessun
  blink: non esiste ancora un overlay occhi chiusi.

Oggi funzionano: **uomo 15 opzioni** (occhi 8, capelli 2, barba 2, top 3), **donna 8** (occhi 8). Tutto il resto
(pelle, colore capelli, preset viso, corporatura, pantaloni, scarpe, accessori, figura intera) richiede nuove immagini.

Novità V5 / busto 1536 (con il manifest pubblicato oggi i piani non cambiano; servono nuove immagini per vederle):
- livelli del gruppo testa con `transform` (affine, tipo `AvatarLayerV5`), applicato da `AvatarLayers` (stile RN attorno
  all'angolo in alto a sinistra, RN ≥ 0.73); 8 corporature per genere con migrazione dei vecchi id in `sanitize`;
- `packages/avatar-engine/src/avatar-memory.ts`: cache di decodifica Skia sopra la LRU del motore (48 / 96 MB per classe
  di telefono), caricamento solo del look a schermo + vicini in md. Non è cablato: l'app non dipende da Skia.

Procedura, già eseguita su una copia temporanea di `integration/redesign-v2` @ `f20edca` (2026-12-08). Tutto verde:

```
git switch -c agent/01-avatar-editor-v4 origin/integration/redesign-v2
node packages/avatar-engine/scripts/import-engine.mjs --from <checkout di evolv-landing> --ref 358b4a5
git apply <evolv-landing>/integration/evolv-app/app-patch.diff
node apps/mobile/scripts/gen-avatar-assets.cjs
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

Risultati attesi, così come misurati:
- import: 84 file;
- pacchetto avatar-engine: typecheck ok; 158 test, 151 passati, 7 saltati (conformità 26/26). Su una macchina carica
  `tests/vendor.test.ts` può superare il timeout di 10 s dell'hook di pulizia con i file in parallelo: rieseguire con
  `npx vitest run --dir tests --no-file-parallelism` nel pacchetto;
- mobile: tsc ok, vitest 61/61; asset in bundle: 56 (erano 28).

Cosa serve da voi:
1. Sostituire le righe di opzioni di `AvatarEditor.tsx` con `AvatarEditorV4` (`engine={avatarEngine}`,
   `showPlanned={SHOW_PLANNED_AVATAR_OPTIONS}`, `onChange={(next) => customizer.apply(next)}`), passare la vista della
   camera (`face`/`bust`; `full` resta disabilitata finché manca il master a figura intera).
2. Verificare su **iPhone/Android reali o simulatore** (Hermes, Metro): tile ≥ 44 pt, crop delle tile senza miniatura, memoria
   (una `AvatarLayers` per tile), respiro con `breathLift` (`sampleIdle(t).breathLift` del motore). Finché non lo fate,
   resta implemented-untested.
3. Decidere la richiesta di contratto 0 del README (estensione editor in una porta v2; `breathOffsetY` per il lift) e
   `AvatarLayer.transform?` in una porta v2 (V5).
4. Se adottate Skia: aggiungere `@shopify/react-native-skia`, usare `createSkiaDecodeCache` / `loadLook` /
   `drawPlanLayer` di `avatar-memory.ts` al posto di `useImage` per livello in `AvatarLayersSkia.tsx` (README del kit), e
   scegliere la classe del telefono (`low` / `default`) misurando la RAM. Mai provato con Skia vero.

Regole: nessuna opzione che non cambia il disegno va mostrata come scelta. Non modificare `vendor/` a mano: si
aggiorna solo con `import-engine.mjs`. Se un commit successivo della landing tocca `src/avatar-engine/**`,
`public/avatar/raster/**` o `tests/avatar-engine.test.ts`, l'import va ri-verificato con la stessa procedura.
