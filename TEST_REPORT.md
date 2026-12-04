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
