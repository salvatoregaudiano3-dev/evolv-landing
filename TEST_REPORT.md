# EVOLV — Test report

_Data: 2026-12-04 · Ambiente: Node 22.23, Chromium (Playwright) headless, build di produzione `next start`_

| Suite | Comando | Risultato |
|---|---|---|
| Lint (ESLint 10, next core-web-vitals + TS) | `npm run lint` | ✅ 0 errori, 0 warning |
| Typecheck | `npm run typecheck` | ✅ |
| Unit (validazione waitlist, curva XP) | `npm test` | ✅ 6/6 |
| Build produzione | `npm run build` | ✅ `/` statica, `/api/waitlist` dinamica |
| API contract | `npm run test:api` | ✅ 6/6 (400, 422×2, honeypot, 503 not_configured, 405) |
| Interazione (iPhone 15) | `npm run test:interaction` | ✅ 10/10 (camera close-up↔full, build, colore capelli, consenso, messaggio onesto 503, FAQ, reduced motion) |
| Visual/responsive | `npm run test:visual` | ✅ iPhone 15, iPhone SE, iPad Mini, desktop 1440: 0 overflow orizzontale, 0 elementi fuori viewport, 0 errori console, 14 sezioni presenti |

## v0.3 — Avatar engine 2.5D (branch `claude/evolv-avatar-25d-v03`)
| Suite | Comando | Risultato |
|---|---|---|
| Lint / typecheck | `npm run lint`, `npm run typecheck` | ✅ 0 errori |
| Unit (waitlist, XP, **motore avatar**) | `npm test` | ✅ 21/21 (sanitize, JSON round-trip, cambio genere, randomize ×200, determinismo, ordine livelli, ogni opzione cambia il disegno, nessun NaN, LOD, blink, registro clip) |
| Interazione (iPhone 15) | `npm run test:interaction` | ✅ 22/22 (camera, corporatura, colore capelli, animazione idle, cambio genere, autosave + reload, export, import con riparazione, JSON non valido, nav nascosta sullo studio, reduced motion) |
| Visual/responsive | `npm run test:visual` | ✅ 4 viewport, 0 overflow, 0 errori console |
| API | `npm run test:api` | ✅ 6/6 |
| Build | `npm run build` | ✅ |
| Prestazioni | `node tests/avatar-perf.mjs <url> [throttle]` | Misure in `AVATAR_ENGINE.md` §8: Chromium headless, **non** iPhone reale |

**Livelli raster (master AI, dicembre 2026):**
- unit 23/23, con 2 nuovi test: master → livello base, scelte non illustrate riportate, inquadrature nella tela 4:5, ancore ordinate, file WebP 1024 × 1536;
- interazione 29/29, con 7 nuovi controlli: master predefinita, WebP servito, Full disabilitato, scelta non illustrata segnalata, "Use master look" per uomo e donna, cambio master.

**Prima parte illustrata (capelli "slick" uomo):** unit 24/24, interazione 33/33 (livello `hairFront` aggiunto e servito, nessuna nota di fallback, badge "Art" nella griglia, ritorno al buzz segnalato), visual OK. Cambio acconciatura → frame dipinto: 19–32 ms a CPU 1×, 44–68 ms a CPU 4× (Chromium headless, non iPhone).

**Barba illustrata (uomo, "Short boxed"):** unit 24/24 (con la combinazione capelli + barba in ordine), interazione 38/38 (4 combinazioni capelli × barba, livello servito), visual OK. Cambio barba → frame dipinto: 22–26 ms a CPU 1×, 50–70 ms a CPU 4×.

**Felpa illustrata (uomo):** unit 24/24 (8 combinazioni in ordine), interazione 40/40 (8 combinazioni dall'interfaccia, livello servito), visual OK. Cambio capo → frame dipinto: 19–30 ms a CPU 1×, 43–61 ms a CPU 4×.

**Canotta illustrata (uomo) + pipeline:** unit 25/25 (12 combinazioni con base corretta e allineamento tra manifest della pipeline e motore), interazione 41/41 (12 combinazioni dall'interfaccia, livelli serviti), visual OK.
Misure in Chromium headless con emulazione iPhone 15, non su iPhone:
- cambio canotta → frame dipinto: 17–27 ms a CPU 1×, 40–59 ms a CPU 4×;
- idle 58–60 FPS;
- solo camera 55–60 FPS;
- cambio tab + camera a CPU 4×: 33–43 FPS su 4 esecuzioni, con un frame isolato da circa 400 ms in 2 esecuzioni su 4. Causa non isolata [ipotesi: decodifica di un'immagine o miniature vettoriali del pannello].

**Top sportivo femminile + caricamento a priorità:** unit 27/27 (canotta femminile con base ridotta, piano di caricamento), interazione 44/44 (solo i livelli a schermo scaricati all'apertura, canotta e t-shirt femminili dall'interfaccia, attesa della decodifica prima dello swap), visual OK.
Prestazioni con `tests/avatar-raster-perf.mjs`: Chromium headless, emulazione iPhone 15, CPU 4×, 3 esecuzioni per versione, stessa sessione scriptata (non iPhone reale):

| Misura | Prima (precarica tutto) | Dopo |
|---|---|---|
| Immagini raster all'apertura | 6 (387 KB) | 1 (75 KB) |
| Fotogrammi > 50 ms nella sessione | 43–59 | 27–42 |
| Fotogrammi > 100 ms | 13–20 | 8–10 |
| Fotogramma peggiore | 433–517 ms | 183–283 ms |
| Memoria del renderer (RSS) dopo l'apertura | 209–213 MB | 198–203 MB |
| Memoria del renderer (RSS) a fine sessione | 379–445 MB | 383–391 MB |
| Tocco → nuovo livello dipinto | 118–396 ms | 141–383 ms |
| Prima canotta femminile | 118 ms (già decodificata) | 207–251 ms |

Lettura onesta:
- la memoria a fine sessione **non** scende: la sessione visita tutte le parti e il browser tiene le bitmap che ha disegnato; il guadagno reale è all'apertura e in rete;
- la prima apertura di un'opzione mai vista costa circa 100 ms in più a CPU 4× (decodifica su richiesta invece che anticipata), ma lo stage non mostra mai un livello vuoto;
- i fotogrammi lenti venivano dalle miniature vettoriali (trace: ricalcolo stili fino a 150 ms, paint fino a 123 ms, composizione fino a 46 ms), non dalla decodifica delle immagini (thread secondari, massimo 90 ms). `content-visibility: auto` sui riquadri li riduce; il fotogramma peggiore resta sopra i 150 ms in tutte le esecuzioni.

Problemi trovati e corretti in v0.3:
- "Use master look" non riallineava la morfologia del volto (preset del genere precedente): ora usa i default del genere;
- id SVG duplicati tra più avatar nella stessa pagina (serializzatore): aggiunto `idPrefix`;
- pelle del torso disegnata sopra i pantaloni: livello `arms` separato e nuovo ordine dei livelli;
- proporzioni a 5,9 teste e spalle strette: correzione a circa 7,3 teste e spalle circa 0,25 dell'altezza;
- clip-path per singolo path = costo dominante: raggruppamento (`clipRuns`);
- camera via tween del viewBox: 15 FPS, sostituita da una trasformazione composita;
- miniature ricomposte a ogni render: memo per valore e `useDeferredValue`.

## Problemi trovati e corretti durante i test
1. **Configuratore mobile**: la riga di categorie scorrevole allargava la griglia, lo stage usciva dallo schermo (nascosto da `overflow-x: clip`). Fix: `minmax(0,1fr)` + `min-w-0`. Aggiunto controllo "elementi fuori viewport" al test.
2. **Hero mobile**: il testo copriva il volto. Avatar riposizionato in alto + gradiente sotto il testo; titolo ridotto su iPhone SE.
3. **Bordo netto dell'immagine hero**: maschera radiale applicata al box dell'immagine.
4. **HUD hero** sovrapposto ai capelli su desktop: spostato in basso, visibile solo ≥1024px.

## Limiti dei test
- Test eseguiti in Chromium con emulazione dispositivi, **non** su Safari/WebKit reale né su iPhone fisico: verificare dalla preview Vercel.
- Nessun test di performance (Lighthouse) eseguito.
- La waitlist con Supabase reale non è testata (Supabase non attivato).

## Deploy
- Vercel, progetto `evolv-landing` (team petdaily, progetto separato), commit `2ecba66`: build **READY** in circa 30 s.
- Verifica live tramite connettore Vercel: `/` → 200, 15 sezioni presenti, noindex attivo; `/api/waitlist` GET → 405 come previsto.
- Accesso protetto da Vercel Authentication su tutti i deployment (pre-lancio). Link di condivisione temporanei generati su richiesta.
- Non verificato: rendering in Safari su iPhone reale (il container non raggiunge *.vercel.app).
