# EVOLV — MASTER PROGRESS

_Ultimo aggiornamento: 2026-12-04 · Versione landing: v0.1 (pre-lancio, non pubblica)_

## Stato generale
| Area | Stato |
|---|---|
| Landing page v0.1 (15 sezioni) | ✅ Implementata |
| Brand (logo vettoriale, palette, Manrope) | ✅ Implementato · logo tracciato da raster, serve master SVG |
| Avatar personalizzabile (demo) | ✅ Mannequin SVG parametrico provvisorio · modello 3D finale mancante |
| Waitlist | 🟡 Codice + migrazione pronti · Supabase **non** attivato (API risponde 503 onesto) |
| Test (lint, typecheck, unit, API, interazione, visual responsive) | ✅ Tutti verdi |
| Repository GitHub `evolv-landing` | ⛔ Bloccato: GitHub non autorizzato nella sessione |
| Preview Vercel | ⛔ Non generata: GitHub non collegato, upload via connettore troppo oneroso (base64), token CLI non concesso |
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

## Prossimi passi (priorità)
1. Collegare GitHub e creare il repo privato `evolv-landing`, poi push del branch `main`.
2. Collegare il progetto Vercel al repo (deploy automatici delle preview).
3. Creare progetto Supabase (free tier), applicare `supabase/migrations/*`, impostare `SUPABASE_URL` / `SUPABASE_ANON_KEY` su Vercel.
4. Produrre gli asset finali (vedi ASSET_REQUIREMENTS.md): render avatar full-body, GLB rigged, film.
5. Privacy policy + termini prima di raccogliere email reali.
6. Dominio definitivo e `robots` index solo al lancio.
