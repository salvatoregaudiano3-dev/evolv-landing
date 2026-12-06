# Prompt di integrazione per la sessione Fable (evolv-app)

Da incollare nella sessione che sviluppa `salvatoregaudiano3-dev/evolv-app`.

---

**Integrazione del motore avatar aggiornato (adapter v04) — incarico per il coordinatore / Agent 01**

Il motore avatar è stato aggiornato in `salvatoregaudiano3-dev/evolv-landing`, branch `claude/evolv-avatar-25d-v03`. Il commit verificato per l'import è **`74d55a9`**.

Novità del motore:
- livelli raster ritagliati, con box per livello;
- manifest v3 con `assetVersion` e hash per file;
- tier `md` / `full`;
- manifest suddiviso per genere sopra 300 parti;
- vista `full` e overlay occhi chiusi, pronti ma inattivi finché mancano le immagini;
- regole di compatibilità e occlusione;
- piano di caricamento progressivo;
- modello di evoluzione del personaggio e transizioni (TypeScript puro, fuori dalla porta v1).

Il kit è in `integration/evolv-app/` di quel branch. Leggi prima `integration/evolv-app/README.md`.

Procedura, già eseguita su una copia temporanea di `integration/redesign-v2` @ `5105071`. Tutto verde:

```
git switch -c agent/01-avatar-engine-v04 origin/integration/redesign-v2
node packages/avatar-engine/scripts/import-engine.mjs --from <checkout di evolv-landing> --ref 74d55a9
git apply <evolv-landing>/integration/evolv-app/app-patch.diff
node apps/mobile/scripts/gen-avatar-assets.cjs
npm run typecheck -w @evolv/avatar-engine && npm test -w @evolv/avatar-engine
npm run typecheck -w @evolv/mobile && npm test -w @evolv/mobile
```

Risultati attesi, così come misurati:
- import: 52 file;
- `adapter-v04.test.ts`: 116 test, 112 passati, 4 saltati. La suite di conformità passa 26/26 sul motore reale e gira anche su tre manifest sintetici: full + blink, split per genere, `vector: false`;
- pacchetto: 154 test, 147 passati, 7 saltati;
- mobile: tsc ok, vitest 61/61.
- `npm run check -w @evolv/avatar-engine` non esiste: usa `typecheck` + `test`.

Cosa cambia:
- `createAvatarEngine` punta a `createAvatarEngineV04`.
- `adapter-v03.ts` e il suo test vengono ritirati. Con il nuovo motore v03 fallisce 3 test su 38:
  - dichiara a tutta tela le dimensioni dei file ritagliati (bug reale);
  - non applica le regole di occlusione.
- Nuovi file:
  - `apps/mobile/src/avatar/customizer-state.ts`: stato di personalizzazione con storage iniettato, undo, dirty, migrazioni, un look per genere. È verificato.
  - `useAvatarCustomizer.tsx` e `components/avatar/AvatarLayers.tsx`: **implemented-untested**. Hanno superato solo il typecheck, nessun rendering su dispositivo.

Cosa serve da voi:
1. Collegare `AvatarLayers` alla schermata Avatar creation e all'`AvatarView` della Home, al posto del segnaposto. Poi verificare il rendering su **iOS e Android reali o su simulatore**: crossfade, `onLoad` con immagini in cache, memoria. Qui nessun rendering React Native è stato verificato; va dichiarato tale finché non lo fate.
2. Verificare la risoluzione Metro/Expo di `vendor/` (estensioni `.ts` negli import) e del subpath `@evolv/avatar-engine/assets/*`. Non è mai stata verificata.
3. Costruire l'adapter con `vector: false`: l'app non disegna il prototipo vettoriale, quindi le opzioni senza illustrazione devono risultare `planned`.
4. Decidere le richieste di contratto elencate nel README:
   - loader del manifest split;
   - overlay nel `LayerPlan` per il blink;
   - viste per genere;
   - sezione evolution in sola lettura;
   - transizioni tra look;
   - pose per rig (bump di versione della porta).
   - Le ha già sollevate anche il modulo evolution: `AvatarStage[]` ufficiale, `daysSinceLastCheckIn` comprensivo di giorni di riposo e freeze, `restDaysLast7`, persistenza delle preferenze di evoluzione e del picco, evento di cambio stadio.
5. Skia non serve per la pila statica di livelli. `AvatarLayersSkia.tsx` è nel kit ma non nella patch: adottatelo solo per animazione per rig sul thread UI, tinte o maschere, snapshot.

Regole: l'evoluzione non produce mai cambi automatici del corpo. La corporatura è una scelta dell'utente, ed è coerente con il vostro commit `e70c814`. Le opzioni senza illustrazione si mostrano come `planned`. Non modificare `vendor/` a mano: si aggiorna solo con `import-engine.mjs`.

Se un commit successivo del branch della landing tocca `src/avatar-engine/**`, `public/avatar/raster/**` o `tests/avatar-engine.test.ts`, l'import va ri-verificato con la stessa procedura.
