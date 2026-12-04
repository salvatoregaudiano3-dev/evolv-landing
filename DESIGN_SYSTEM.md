# EVOLV — Design System v0.1

## Brand
- **Nome**: EVOLV · **Wordmark**: `evolv.` (punto in accento ember) · **Slogan**: Create yourself. Become more.
- **Logo**: montagna minimalista a tre cime. `MOUNTAIN_PATH` in `src/components/brand/Logo.tsx`, vettorializzato dal PNG ufficiale (viewBox 400×220). Area di rispetto: ½ altezza del simbolo. Mai deformare, ruotare o ricolorare fuori palette.

## Colori
| Token | Hex | Uso |
|---|---|---|
| `ink` | #0B0B0C | sfondo principale (nero) |
| `coal` | #151517 | livello intermedio |
| `graphite` | #222326 | card e superfici app (antracite) |
| `steel` | #2E2F33 | bordi su antracite |
| `ivory` | #F3EEE5 | testo primario, CTA, indicatori (avorio) |
| `ivory-dim` | #B9B4AB | testo secondario |
| `mute` | #8A877F | etichette, meta |
| `ember` | #C8A27A | accento caldo (luce chiave dell'avatar): XP, level-up, punto del wordmark. Usare con parsimonia |

Contrasto: ivory su ink ≈ 17:1; ivory-dim su ink ≈ 9:1; mute su ink ≈ 5.3:1 (AA).

## Tipografia — Manrope
| Ruolo | Specifiche |
|---|---|
| Display (hero/sezioni) | 600, tracking −0.045em, line-height 0.95, `clamp()` fluido |
| Titoli card | 600, tracking −0.03em, 20–24px |
| Body | 400–500, 15–17px, line-height 1.6, colore ivory-dim |
| Eyebrow | 600, 11px, uppercase, tracking 0.24em, colore mute, formato `NN — Label` |

## Superfici
- `card`: gradiente bianco 4.5%→1.5%, bordo ivory 8%, raggio 28px.
- `glass`: rgba(22,22,24,.62) + blur 18px (nav, HUD, notifiche).
- Schermate app: card `graphite/70`, raggio 16px, anelli circolari, barre sottili 4–6px, numeri tabulari.

## Movimento
| Token | Valore | Uso |
|---|---|---|
| ease principale | `expo.out` / cubic-bezier(0.16,1,0.3,1) | reveal, UI |
| ease camera | `expo.inOut` | cambi inquadratura avatar, transizioni scena |
| durata reveal | 1.1–1.3s, stagger 0.08–0.12 | |
| micro-interazioni | 300–500ms, `active:scale-95` | bottoni, tile |
Regole: solo transform/opacity; scrub per storytelling; niente scroll-jacking; rispetto di `prefers-reduced-motion`.

## Componenti
`Lockup`, `Mountain`, `SectionHeader`, `SplitHeading`, `Reveal`, `Ring`, `ConceptTag`, `PhoneFrame`, `TabBar`, `Mannequin`, `Customizer`.

## Etichettatura onesta (obbligatoria)
Ogni anteprima non funzionante usa `ConceptTag` o una nota "Sample data / Concept / Planned".
