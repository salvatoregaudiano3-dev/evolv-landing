# EVOLV — Architettura del progetto

## Stack
| Tecnologia | Versione | Uso | Licenza |
|---|---|---|---|
| Next.js (App Router, Turbopack, Cache Components) | 16.5.0 | framework, SSG della landing, route handler API | MIT |
| React | 19.3 | UI | MIT |
| TypeScript | 5 | tipizzazione | Apache-2.0 |
| Tailwind CSS | 4.3 | design tokens + utility | MIT |
| GSAP + ScrollTrigger, @gsap/react | 3.15 | animazioni e scroll storytelling | GSAP Standard "no charge" License (uso commerciale gratuito, incl. plugin) |
| @supabase/supabase-js | 2.x | waitlist (futura) | MIT |
| Manrope (next/font/google, self-hosted al build) | — | tipografia | SIL OFL 1.1 |
| Playwright (preinstallato, solo test) | — | test visual/interazione | Apache-2.0 |

Motion (Framer Motion) **non** aggiunto: GSAP copre tutte le esigenze, una libreria in meno nel bundle.
Three.js / model-viewer **non** ancora aggiunti: verranno introdotti solo quando esisterà il modello GLB definitivo.

## Struttura
```
src/
  app/
    layout.tsx            font, metadata (noindex pre-lancio), viewport iOS
    page.tsx              composizione delle 15 sezioni
    globals.css           design tokens (@theme) + utility
    api/waitlist/route.ts POST → Supabase, 503 onesto se non configurato
    icon.png, apple-icon.png
  components/
    brand/Logo.tsx        Mountain (SVG tracciato), Wordmark, Lockup
    avatar/Mannequin.tsx  avatar parametrico SVG (stand-in del 3D)
    avatar/Customizer.tsx configuratore avatar 2.5D (v0.3)
    avatar/AvatarSvg.tsx  renderer SVG del motore avatar
    phone/                PhoneFrame CSS + schermate dell'app
    sections/             una sezione = un file
    ui/                   Reveal, SplitHeading, SectionHeader, Ring, ConceptTag
  avatar-engine/          motore avatar 2.5D in TS puro (catalogo, config JSON, parti, compose, animazione) → AVATAR_ENGINE.md
  lib/
    avatar.ts             tipi + opzioni avatar (contratto per il futuro modello 3D)
    content.ts            asset e copy sostituibili (HERO_AVATAR, FILM_SRC, FAQ…)
    gsap.ts               registrazione plugin, config iOS
    intro.ts, waitlist.ts, xp.ts
supabase/migrations/      schema waitlist + RLS (solo insert per anon)
tests/                    unit (node:test), api, interaction, visual
```

## Scelte chiave
- **Scroll naturale**: niente smooth-scroll hijacking. Pin GSAP solo su desktop (timeline); su mobile `position: sticky` CSS e reveal leggeri. `ScrollTrigger.config({ ignoreMobileResize: true })` evita ricalcoli con la barra di Safari.
- **Animazioni solo transform/opacity** (GPU-friendly su iPhone); il concept reel si mette in pausa fuori viewport.
- **Reduced motion**: tutte le timeline controllano `prefers-reduced-motion`; l'intro viene saltata.
- **Avatar come contratto**: `AvatarConfig` descrive gli slot (hair, face, eyes, beard, skin, build, outfit, accessories). Quando arriverà il GLB, si sostituisce solo `Mannequin` mantenendo UI e stato.
- **Pagina statica** (○ prerender) + un'unica funzione dinamica `/api/waitlist`.

## Variabili d'ambiente
| Nome | Dove | Note |
|---|---|---|
| `SUPABASE_URL` | Vercel (server) | assente → API 503 `not_configured` |
| `SUPABASE_ANON_KEY` | Vercel (server) | chiave pubblica; RLS consente solo INSERT |

## Comandi
```
npm run dev | build | start
npm run lint | typecheck | test
npm run test:api | test:interaction | test:visual   (richiedono server su :3000)
npm run check   (lint + typecheck + unit + build)
```
