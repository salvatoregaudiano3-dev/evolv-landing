# EVOLV — MASTER PROGRESS

_Ultimo aggiornamento: 2026-12-04 · Versione landing: v0.1 (pre-lancio, non pubblica)_

## Stato generale
| Area | Stato |
|---|---|
| Landing page v0.1 (15 sezioni) | ✅ Implementata |
| Brand (logo vettoriale, palette, Manrope) | ✅ Implementato · logo tracciato da raster, serve master SVG |
| Avatar personalizzabile | 🟡 **v0.3 (branch `claude/evolv-avatar-25d-v03`)**: motore 2.5D vettoriale modulare (uomo/donna, 13 categorie, respiro + blink), salvataggio locale, import/export JSON · qualità da prototipo, mancano asset illustrati e viste laterali (vedi `AVATAR_ENGINE.md`, `AVATAR_ASSET_MANIFEST.md`) · v0.2 Rocketbox 3D conservata su `claude/evolv-avatar-v02` (non approvata) |
| Waitlist | 🟡 Codice + migrazione pronti · Supabase **non** attivato (API risponde 503 onesto) |
| Test (lint, typecheck, unit, API, interazione, visual responsive) | ✅ Tutti verdi |
| Repository GitHub `evolv-landing` | ✅ privato, branch `main`, cronologia completa (push senza force) |
| Vercel | ✅ progetto `evolv-landing` collegato al repo, deploy automatico a ogni push, protetto da Vercel Authentication |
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

## v0.3 — livelli raster (dicembre 2026)
- Master AI uomo e donna integrate nel configuratore (modalità Illustrated, busto e volto). Motore riallineato alle ancore misurate. Verifica e correzioni in `AVATAR_AI_ASSET_LIST.md` §8.
- Prossimo passo: 1 variante di prova (capelli uomo), poi lo script di estrazione per differenza, poi le altre immagini.

## Prossimi passi (priorità)
1. ✅ Repo GitHub + progetto Vercel collegati.
2. Verificare la landing su iPhone reale (Safari).
3. Creare progetto Supabase (free tier), applicare `supabase/migrations/*`, impostare `SUPABASE_URL` / `SUPABASE_ANON_KEY` su Vercel.
4. Produrre gli asset finali (vedi ASSET_REQUIREMENTS.md): render avatar full-body, GLB rigged, film.
5. Privacy policy + termini prima di raccogliere email reali.
6. Dominio definitivo e `robots` index solo al lancio.
