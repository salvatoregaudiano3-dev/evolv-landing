# EVOLV — Brief per ChatGPT: lotto 1, figura intera e corporature (V5)

> **Prima di questo lotto: il lotto sperimentale** ([`AVATAR_V5_LAB_BRIEF.md`](AVATAR_V5_LAB_BRIEF.md), 53 immagini in ondate). Il lotto 1 completo parte solo dopo i verdetti T3, T4 e T6. Le immagini sperimentali usano gli stessi nomi e gli stessi prompt, quindi nessuna va rifatta.

> **Il brief precedente (8 immagini, 7 dicembre) è sospeso.** È stato scritto per una sola corporatura e per teste con i capelli disegnati nella base. Se hai già generato quelle immagini, tienile come materiale di prova, non come asset finali. Perché: `AVATAR_INCLUSIVE_PLAN.md` §0.

Il lotto 1 contiene **33 immagini per genere, 66 in tutto**. Prompt completi e tabelle: `AVATAR_ASSET_PRODUCTION_LIST.md` §2–3. Qui sotto trovi l'ordine e i primi prompt già composti per la corporatura `medium`. Le altre corporature si ottengono sostituendo la frase `{BUILD}` con quella della tabella §3 della lista.

## Prima di iniziare
- Una chat per immagine, con i riferimenti indicati allegati.
- Salva in PNG e rinomina esattamente.
- Busto 1024 × 1536. Figura intera in rapporto 1:2. Se l'app ti dà solo 2:3, va bene, purché il corpo sia intero e con margini: l'importatore li porterà a 1:2 (modifica E1, da fare prima dell'import).
- Ogni immagine si guarda accanto al riferimento: stesso viso, stessa luce. Nessun corpo appare triste, curvo o caricaturale.

## Ordine (per ciascun genere)
| # | File | Allegare |
|---|---|---|
| 1 | `m_bust_face_p01~warm.png` / `f_bust_face_p01~beige.png` | master busto (`m_bust_master.webp` / `f_bust_master.webp`) |
| 2 | `{g}_bust_base_medium.png` | #1 |
| 3 | `{g}_full_base_medium.png` | #1, #2 |
| 4–10 | `{g}_bust_base_{very-slim, slim, athletic, muscular, stocky|curvy, full, very-full}.png` | #1 |
| 11–17 | `{g}_full_base_{…stesse 7}.png` | #1, la base busto della stessa corporatura, #3 |
| 18–25 | `{g}_full_outfit-default_{build}.png` (8) | la base intera della stessa corporatura |
| 26–33 | `{g}_bust_top_tee~{build}.png` (8) | la base busto della stessa corporatura |

## Prompt composti — uomo

**#1 `m_bust_face_p01~warm.png`**
```
Edit the attached image. Change ONLY the hair and facial hair: very short, even buzz-cut hair about 3 mm long following exactly the same hairline, and a clean-shaven face with no stubble. Keep exactly the same person, face, identity, skin tone, black t-shirt, lighting, camera, framing, pose, scale and canvas size (1024x1536). Photorealistic high-end illustrated digital painting with natural skin texture, exactly the style, lighting and colour grading of the attached reference: warm key light from the upper left, soft fill from the right, cool rim light from behind on the right. Strict front view, camera straight on, no head tilt, no rotation. Transparent background; if transparency is not possible, a flat uniform #808080 grey with no shadows and no floor. Avoid: cartoon, anime, comic, 3d render, plastic or glossy skin, airbrushing, caricature, deformed hands, logos, text, watermark, head tilt, turned head, three-quarter view, a different person, a different face, a changed hairline, changed lighting, a changed camera, zoom, a background gradient, any change outside the hair and facial hair.
```

**#2 `m_bust_base_medium.png`**
```
Edit the attached image. Change ONLY the body below the chin and the clothing: give the same person an average build: average shoulders, average arms and legs, a little natural softness at the waist, wearing a plain fitted black sleeveless athletic tank top. The neck, shoulders, chest and upper arms follow this body type naturally. Keep exactly the same head, face, identity, hair, skin tone, lighting, camera, framing (cropped at mid-chest as in the reference), head position, head size and canvas size (1024x1536). Show this body with the same dignity, confidence and care as any other body type: the same relaxed upright posture, the same calm, friendly, neutral expression, realistic natural proportions, natural unretouched skin. No idealisation and no exaggeration. Photorealistic high-end illustrated digital painting with natural skin texture, exactly the style, lighting and colour grading of the attached reference: warm key light from the upper left, soft fill from the right, cool rim light from behind on the right. Strict front view, camera straight on, no head tilt, no rotation. Transparent background; if transparency is not possible, a flat uniform #808080 grey with no shadows and no floor. Avoid: cartoon, anime, 3d render, plastic or glossy skin, airbrushing, caricature, exaggerated body proportions, sad or ashamed expression, slouching, before/after styling, logos, text, watermark, head tilt, a different person, a different face, changed lighting, a changed camera, zoom, any change outside the body and clothing.
```

**#3 `m_full_base_medium.png`**
```
Create a full-body image of the SAME person as the attached images, with an average build: average shoulders, average arms and legs, a little natural softness at the waist. Same face, same hair, same skin tone, same lighting and painting style. Standing upright, strict front view, head level, arms relaxed and held slightly away from the body with open hands, feet hip-width apart, barefoot, weight on both feet. Wearing ONLY a plain fitted black sleeveless athletic tank top and short fitted black athletic boxer-brief shorts (upper-thigh length). The whole body is visible: the top of the head about 4% below the top edge, the soles of the feet about 3% above the bottom edge, body centred. Tall portrait canvas, aspect ratio 1:2 (1024x2048). Show this body with the same dignity, confidence and care as any other body type: the same relaxed upright posture, the same calm, friendly, neutral expression, realistic natural proportions, natural unretouched skin. No idealisation and no exaggeration. Photorealistic high-end illustrated digital painting with natural skin texture, exactly the style, lighting and colour grading of the attached reference: warm key light from the upper left, soft fill from the right, cool rim light from behind on the right. Transparent background; if transparency is not possible, a flat uniform #808080 grey with no shadows and no floor. Avoid: cartoon, anime, 3d render, plastic skin, caricature, exaggerated body proportions, sad or ashamed expression, slouching, deformed hands, extra fingers, logos, text, watermark, cropped head, cropped feet, a different person, a different face, a floor, shadows on the background.
```

## Prompt composti — donna
- **#1 `f_bust_face_p01~beige.png`:** come #1 uomo, ma la prima frase diventa: `Edit the attached image. Change ONLY the hair: all of the hair pulled tightly back into a small, low bun that is completely hidden behind the head, a smooth hairline, no loose strands, both ears fully visible.` In fondo, "outside the hair and facial hair" diventa "outside the hair".
- **#2 `f_bust_base_medium.png`:** come #2 uomo, con:
  - corporatura `an average build: average shoulders, natural soft curves at the waist and hips, average arms and legs`;
  - abbigliamento `a plain fitted black sports bra top with wide straps`.
- **#3 `f_full_base_medium.png`:** come #3 uomo, con la stessa corporatura femminile e l'abbigliamento `a plain fitted black sports bra top with wide straps and short fitted black athletic briefs (upper-thigh length)`.

## Corporature successive
Per le altre basi (#4–17) usa gli stessi prompt, sostituendo la frase della corporatura con quella della tabella §3 della lista. Nelle basi intere aggiungi prima di "Show this body…":
```
Keep the head size, head position, camera distance and foot line identical to the attached medium full-body image; only the body changes.
```

## Cosa sblocca il lotto 1
- Vista Full abilitata con 8 corporature reali per genere, con outfit predefinito e t-shirt nel busto. Serve anche il lavoro del motore E1–E4 (piano §6).
- Test T3 (capi tra corporature), T4 (testa innestata) e T6 (regolazione graduale), che decidono il numero di immagini dei lotti successivi.
