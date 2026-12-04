# EVOLV — Asset richiesti

## Asset ricevuti
| File | Uso attuale |
|---|---|
| Immagine 1 — schermata personalizzazione avatar | ritaglio provvisorio `public/avatar/hero-provisional.webp` (640×885) per l'hero; riferimento layout del configuratore |
| Immagine 2 — `EVOLV-logo-originale.png` (screenshot da iPhone) | logo vettorializzato in `Logo.tsx`; icone `src/app/icon.png`, `apple-icon.png`; originale in `public/brand/` |
| Immagine 3 — griglia 14 schermate app | riferimento per schermate interne, timeline, sfide, coach |
| **Immagini 4 e 5 — riferimenti Bevel** | **NON ricevute** nella sessione |

⚠ La griglia (Immagine 3) mostra il vecchio nome **"SVS — Se Versus Se"**: non è stato usato nella landing. Le schermate future vanno aggiornate al brand EVOLV.

## Mancanti (priorità)
| # | Asset | Specifiche | Dove si sostituisce |
|---|---|---|---|
| 1 | **Render hero avatar full-body** | ≥ 2400 px di lato lungo, sfondo neutro scuro o PNG/WebP con alpha, luce calda laterale come Immagine 1, figura intera | `HERO_AVATAR` in `src/lib/content.ts` |
| 2 | **Modello 3D avatar** | GLB/glTF rigged, PBR, < 8 MB, morph target/varianti per gli slot di `AvatarConfig`, licenza commerciale | sostituisce `Mannequin.tsx` (model-viewer o three.js) |
| 3 | **Logo master** | SVG/AI originale del designer (il PNG ricevuto è uno screenshot JPEG-like da 690 px) | `MOUNTAIN_PATH` |
| 4 | **Film di presentazione** | MP4 H.264 + WebM, 1080p, ≤ 15 MB, 20–40 s, poster JPG | `FILM_SRC`, `FILM_POSTER` |
| 5 | Render avatar per Day 1/30/90/365 | stessa posa, 4 stadi | `Timeline.tsx` |
| 6 | Ambienti mondo virtuale | 3 sfondi 16:9 a livelli (far/mid/near) | `World.tsx` |
| 7 | Immagine Open Graph | 1200×630 | `layout.tsx` metadata |
| 8 | Riferimenti Bevel (img 4–5) | — | revisione schermate app |
| 9 | Testi legali | privacy policy, termini, contatto | footer, waitlist |

## Fonti open source valutate (non ancora integrate)
- **Ready Player Me**: avatar 3D generati, ma licenza/termini d'uso commerciale vincolanti: da verificare prima dell'uso.
- **MakeHuman** (CC0 per i modelli esportati): buona base per un avatar semi-realistico personalizzato. Consigliato.
- **Mixamo** (Adobe): animazioni gratuite anche per uso commerciale, ma richiede account Adobe.
- **Google model-viewer** (Apache-2.0): visualizzazione GLB leggera su iOS, consigliato per la v0.2.


## v0.2 — Personaggi 3D integrati
| File | Origine | Licenza |
|---|---|---|
| `public/avatar/3d/{m-kai,m-dre,m-luca,m-marco}.glb` | Rocketbox Male_Adult_09 / 04 / 11 / 07 | MIT © 2020 Microsoft |
| `public/avatar/3d/{f-sofia,f-elin,f-mei,f-amara}.glb` | Rocketbox Female_Adult_08 / 13 / 12, Female_Party_02 | MIT © 2020 Microsoft |
| `public/avatar/3d/thumbs/*.webp` | render real-time degli stessi GLB (thumbnail + poster di fallback) | derivati |
| `public/avatar/3d/LICENSE-Microsoft-Rocketbox.txt` | testo MIT originale (obbligatorio) | — |

Pipeline: FBX + TGA 2048 → texture 1024 → three.js FBXLoader/GLTFExporter (Chromium headless) → `gltf-transform optimize --compress meshopt --texture-compress webp`. ~7,4k triangoli, 81 ossa (Biped) per personaggio.

Limiti degli asset: estetica 2010–2015 (qualità "NPC videogioco"), outfit casual non coerenti col brand, nessun morph per viso/corpo, capelli e vestiti non separabili.

### Per arrivare alla qualità del riferimento (v0.3)
1. **Pipeline modulare open source:** MPFB2 (Blender, asset CC0, `bpy` 5.x disponibile da PyPI) per corpo e volto parametrici, più capelli e abiti dedicati realizzati da un 3D artist. Tempo stimato: settimane, non giorni.
2. **Asset a pagamento:** Character Creator 4 (Reallusion) o Human Generator Ultimate ($128 per la licenza commerciale). Richiedono l'approvazione esplicita del budget.
3. **SDK avatar commerciali** (Avatar SDK/MetaPerson, Genies, ecc.): da valutare per costi e termini. Ready Player Me è stato chiuso il 31/01/2026.
