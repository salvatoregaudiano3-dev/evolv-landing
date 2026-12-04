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
    avatar/Customizer.tsx demo di personalizzazione
    phone/                PhoneFrame CSS + schermate dell'app
    sections/             una sezione = un file
    ui/                   Reveal, SplitHeading, SectionHeader, Ring, ConceptTag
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


## v0.2 — Avatar Studio
- `src/lib/avatar3d.ts`: catalogo dei personaggi e stato dello studio (puro, testato).
- `src/components/avatar/studioEngine.ts`: classe `StudioEngine` (three.js) che gestisce:
  - renderer, luci e camera;
  - posa delle braccia calcolata dalle ossa, idle procedurale e tint dei capelli via `onBeforeCompile`;
  - drag e pausa fuori viewport o con il tab nascosto;
  - tier dei dispositivi: low quando `deviceMemory` ≤ 4, `hardwareConcurrency` ≤ 4 o saveData attivo; in quel caso niente shadow map e DPR ≤ 1,5.
- `src/components/avatar/AvatarStage.tsx`: carica il chunk three.js solo quando lo stage è entro circa 800 px dal viewport. Mostra un poster statico durante il caricamento e come fallback senza WebGL o in caso di context loss.
- `src/components/avatar/Customizer.tsx`: interfaccia dello studio.
- `Nav.tsx`: un IntersectionObserver sullo studio nasconde la nav.
