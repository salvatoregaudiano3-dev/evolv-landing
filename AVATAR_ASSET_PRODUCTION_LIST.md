# EVOLV — Lista di produzione delle immagini avatar (V5, personalizzazione inclusiva)

_Dicembre 2026. Sostituisce la V4: la vecchia versione è nella storia git, commit 5297463. Piano tecnico, motivazioni, conteggi e test: [`AVATAR_INCLUSIVE_PLAN.md`](AVATAR_INCLUSIVE_PLAN.md). Primo lotto pronto da incollare: [`AVATAR_CHATGPT_BRIEF.md`](AVATAR_CHATGPT_BRIEF.md).
Gli id sono quelli di `src/avatar-engine/catalog.ts`. Le 8 corporature e p08 "Full" sono proposte del piano (E2, §3.3)._

**Regole fisse:**
- Nessuna immagine segnaposto. Un'opzione senza immagine reale resta pianificata e non viene offerta.
- Nessuna corporatura è presentata come migliore, più sana o come traguardo (piano §5).
- Priorità: 1 figura intera, 2 corporature, 3 volti e carnagioni, 4 parità (regola di ogni lotto), 5 capelli e abbigliamento, 6 animazioni.

## 1. Stato reale
| Esiste | Uso nella V5 |
|---|---|
| `art/avatar/masters/m_bust_master.webp` (warm #C99270, capelli `crop`, barba corta, t-shirt), `f_bust_master.webp` (beige #D3A07C, `ponytail`, t-shirt) | **riferimento** per la nuova testa p01 (L1-01) e fonte per estrarre `crop`, `ponytail` e la barba per differenza |
| Parti m `hair:slick`, `beard:short`, `top:hoodie`, `top:tank`; f `top:tank` (needs-fix) | restano attive finché le basi V5 non le sostituiscono; poi `slick` e `beard:short` si riestraggono, i top si rifanno per corporatura |
| Colore occhi (7 + master, per genere) | derivato: si rigenera automaticamente su ogni testa |

## 2. Regole comuni

**Tele:**
- Busto: **1024 × 1536** (2:3).
- Figura intera: **1024 × 2048** (1:2). Se ChatGPT offre solo 2:3, 1024 × 1536 con tutto il corpo dentro: l'importatore aggiunge i margini (modifica **E1**, da fare prima del lotto 1).
- Mai ritagliare o ridimensionare a mano.

**Una chat per immagine, con i riferimenti indicati.** Modifiche in serie nella stessa chat fanno cambiare il volto.

**[S] Blocco di stile** (in fondo a ogni prompt):
```
Photorealistic high-end illustrated digital painting with natural skin texture, exactly the style, lighting and colour grading of the attached reference: warm key light from the upper left, soft fill from the right, cool rim light from behind on the right. Strict front view, camera straight on, no head tilt, no rotation. Transparent background; if transparency is not possible, a flat uniform #808080 grey with no shadows and no floor.
```
**[D] Dignità** (in ogni immagine con corpo):
```
Show this body with the same dignity, confidence and care as any other body type: the same relaxed upright posture, the same calm, friendly, neutral expression, realistic natural proportions, natural unretouched skin. No idealisation and no exaggeration.
```
**[N] Negativo** (sempre, sostituire {ELEMENT}):
```
Avoid: cartoon, anime, comic, 3d render, plastic or glossy skin, airbrushing, caricature, exaggerated body proportions, sad or ashamed expression, slouching, before/after styling, deformed hands, extra fingers, logos, text, watermark, head tilt, turned head, three-quarter view, cropped head, cropped feet, a different person, a different face, a changed hairline, changed lighting, a changed camera, zoom, a background gradient, a floor, shadows on the background, any change outside the {ELEMENT}.
```

**Nomi.** Richiedono l'estensione E1 dell'importatore per `base`, `outfit-default` e il suffisso `~{build}`.

| Tipo | Nome |
|---|---|
| Testa | `{g}_bust_face_{pNN}~{tone}.png` |
| Base | `{g}_{bust|full}_base_{build}[~{tone}].png` |
| Outfit predefinito | `{g}_full_outfit-default_{build}.png` |
| Capo | `{g}_{bust|full}_{top|bottom}_{id}~{build}.png` |
| Scarpe | `{g}_full_shoes_{id}.png` |
| Capelli | `{g}_bust_hair_{id}[~{colour}].png` |
| Barba | `m_bust_beard_{id}.png` |
| Accessorio | `{g}_{bust|full}_acc_{id}[~{build}].png` |
| Occhi chiusi | `{g}_bust_eyesclosed_{pNN}.png` + `.json` con `when` |

**Consegna:** zip, poi `python3 -I scripts/avatar/import_batch.py --from <zip> --dry-run`, poi senza `--dry-run`. Un file rifiutato si rigenera, non si ritocca.

**Soglie di accettazione** (QA geometrico, `qa_thresholds.json`):
- volto invariato ≤ 4;
- registrazione ≤ 22;
- testa e collo dei capi ≤ 4;
- riscalatura ≤ 0,10;
- secondo collo ≤ 0,06;
- spalle ≤ 0,35 / 0,10;
- cucitura dritta ≤ 0,7;
- budget dei file da `FILE_BUDGETS`.

Il QA non giudica identità e stile: ogni lotto si guarda.

---

## 3. Lotto 1 — Figura intera e corporature (33 immagini per genere)

Ordine:
1. L1-01;
2. L1-02 `medium`;
3. L1-03 `medium`;
4. le altre corporature;
5. L1-04;
6. L1-05.

### Corporature `{BUILD}`
| id | m | f |
|---|---|---|
| `very-slim` | a very slim, narrow frame: narrow shoulders, slender arms and legs, very low body fat, visible collarbones; natural, not emaciated | a very slim, narrow frame: narrow shoulders, slender arms and legs, a small bust, very low body fat, visible collarbones; natural, not emaciated |
| `slim` | a slim frame: slightly narrow shoulders, slender arms and legs, low body fat | a slim frame: slightly narrow shoulders, slender arms and legs, slight natural curves |
| `medium` | an average build: average shoulders, average arms and legs, a little natural softness at the waist | an average build: average shoulders, natural soft curves at the waist and hips, average arms and legs |
| `athletic` | an athletic build: proportionate shoulders, lightly defined arms and legs, a flat stomach | an athletic build: lightly defined shoulders, arms and legs, a flat stomach, firm thighs |
| `muscular` | a muscular build: broad shoulders, thick muscular arms and legs, a developed chest and back | a muscular build: strong muscular shoulders and arms, a defined abdomen, thick muscular thighs |
| `stocky` (m) / `curvy` (f) | a stocky, solid build: broad shoulders, a thick neck, a wide waist, heavy strong arms and legs | a curvy hourglass build: a full bust, a defined waist, wide hips and full thighs |
| `full` | a full-figured build: a soft rounded body, fuller arms and thighs, a rounded stomach | a full-figured build: a soft rounded body, fuller arms, a rounded stomach, wide hips and full thighs |
| `very-full` | a very full-figured, plus-size build: a large soft body, very full arms and thighs, a large rounded stomach | a very full-figured, plus-size build: a large soft body, very full arms, a large rounded stomach, very wide hips and full thighs |

### Abbigliamento di base `{BASE}`
- m: `a plain fitted black sleeveless athletic tank top and short fitted black athletic boxer-brief shorts (upper-thigh length)`.
- f: `a plain fitted black sports bra top with wide straps and short fitted black athletic briefs (upper-thigh length)`.

Nel busto si vede solo la parte superiore.

### L1-01 Testa p01 con capelli corti — `m_bust_face_p01~warm.png`, `f_bust_face_p01~beige.png`
Allegare la master busto del genere (`art/avatar/masters/{g}_bust_master.webp`).
- m:
  ```
  Edit the attached image. Change ONLY the hair and facial hair: very short, even buzz-cut hair about 3 mm long following exactly the same hairline, and a clean-shaven face with no stubble. Keep exactly the same person, face, identity, skin tone, black t-shirt, lighting, camera, framing, pose, scale and canvas size (1024x1536).
  ```
  + [S] + [N] ({ELEMENT} = hair and facial hair).
- f:
  ```
  Edit the attached image. Change ONLY the hair: all of the hair pulled tightly back into a small, low bun that is completely hidden behind the head, a smooth hairline, no loose strands, both ears fully visible. Keep exactly the same person, face, identity, skin tone, black t-shirt, lighting, camera, framing, pose, scale and canvas size (1024x1536).
  ```
  + [S] + [N].

### L1-02 Base busto per corporatura — `{g}_bust_base_{build}.png` (8)
Allegare L1-01.
```
Edit the attached image. Change ONLY the body below the chin and the clothing: give the same person {BUILD}, wearing {BASE}. The neck, shoulders, chest and upper arms follow this body type naturally. Keep exactly the same head, face, identity, hair, skin tone, lighting, camera, framing (cropped at mid-chest as in the reference), head position, head size and canvas size (1024x1536).
```
+ [D] + [S] + [N] ({ELEMENT} = body and clothing).

### L1-03 Base intera per corporatura — `{g}_full_base_{build}.png` (8)
Allegare L1-01 e L1-02 della stessa corporatura. Per ogni corporatura diversa da `medium`, allegare anche `{g}_full_base_medium.png`.
```
Create a full-body image of the SAME person as the attached images, with {BUILD}. Same face, same hair, same skin tone, same lighting and painting style. Standing upright, strict front view, head level, arms relaxed and held slightly away from the body with open hands, feet hip-width apart, barefoot, weight on both feet. Wearing ONLY {BASE}. The whole body is visible: the top of the head about 4% below the top edge, the soles of the feet about 3% above the bottom edge, body centred. Tall portrait canvas, aspect ratio 1:2 (1024x2048). [Builds other than medium:] Keep the head size, head position, camera distance and foot line identical to the attached medium full-body image; only the body changes.
```
+ [D] + [S] + [N] ({ELEMENT} = body).

### L1-04 Outfit predefinito, figura intera — `{g}_full_outfit-default_{build}.png` (8)
Allegare L1-03 della stessa corporatura. Da questa immagine escono `top:tee`, `bottom:joggers` (m) o `bottom:leggings` (f) e `shoes:trainers`.
- m: `{DEFAULT}` = `a plain black fitted crew-neck t-shirt, black tapered joggers ending at the ankle and white minimalist low-top running shoes with white soles`.
- f: `{DEFAULT}` = `a plain black fitted crew-neck t-shirt, black high-waist full-length leggings and white minimalist low-top running shoes with white soles`.
```
Edit the attached image. Dress the person in {DEFAULT}. The clothes fit this body type naturally, with realistic folds and drape. Nothing else changes: the same body shape, pose, arms, hands, face, hair, skin, lighting, framing and canvas.
```
+ [S] + [N] ({ELEMENT} = clothing).

### L1-05 T-shirt nel busto — `{g}_bust_top_tee~{build}.png` (8)
Allegare L1-02 della stessa corporatura.
```
Edit the attached image. Change ONLY the clothing: a plain black fitted crew-neck t-shirt over the same body, fitting this body type naturally with realistic folds. Nothing else changes: the same body shape, neck, shoulders, face, hair, skin, lighting, framing and canvas.
```
+ [S] + [N].

Test eseguiti su questo lotto: T3 (capi tra corporature), T4 (testa innestata), T6 (regolazione graduale).

---

## 4. Lotto 2 — Volti e carnagioni (18 immagini per genere)

### L2-01 Preset — `{g}_bust_face_{pNN}~{tone master}.png` (7: p02–p08; tono master: m `warm`, f `beige`)
Allegare L1-01 del genere.
```
Edit the attached image. Change ONLY the face: {PRESET}. Keep exactly the same short hair, hairline, skull shape and top of the head, ears (same position and size), neck, clothing, skin tone, lighting, camera, framing, pose, scale and canvas size. A different, natural, realistic adult face of the same age range.
```
+ [S] + [N] ({ELEMENT} = face).

| | m | f |
|---|---|---|
| p02 | an angular face with high cheekbones, hooded eyes, straight brows, a slightly aquiline nose and thinner lips | an oval face, round eyes, high arched brows, a button nose and cupid's-bow lips |
| p03 | a square face with a strong wide jaw, almond eyes, bold thick straight brows, a wide nose and balanced lips | an angular face, upturned eyes, fine brows, a straight nose and thinner lips |
| p04 | a round soft face, round eyes, soft arched brows, a small button nose and full lips | a round soft face, almond eyes, soft arched brows, a wider nose and full lips |
| p05 | a long narrow face, upturned eyes, fine brows, a narrow nose and wide lips | a long face, hooded eyes, straight brows, a slightly aquiline nose and balanced lips |
| p06 | an oval face with monolid eyes, straight brows, a narrow nose and balanced lips | an oval face with monolid eyes, fine brows, a narrow nose and balanced lips |
| p07 | a square face, hooded eyes, thick brows, a wide nose and full lips | a square face, almond eyes, bold straight brows, a straight nose and wide lips |
| p08 "Full" (proposta) | a full round face with full cheeks, a soft rounded jawline and a soft under-chin, almond eyes, soft brows, a wide nose and full lips | a full round face with full cheeks, a soft rounded jawline and a soft under-chin, round eyes, soft brows, a button nose and full lips |

### L2-02 Toni — `{g}_bust_face_p01~{tone}.png` (9: tutti tranne il tono master)
Allegare L1-01.
```
Edit the attached image. Change ONLY the colour of all visible skin (face, ears, neck, shoulders, arms) to {TONE}, with natural undertones, realistic subsurface warmth in the shadows and the same skin texture detail. The face shape, facial features, hair texture and hair colour stay exactly the same; only the skin colour changes. Keep the same lighting direction, camera, framing, pose, scale and canvas.
```
+ [S] + [N] ({ELEMENT} = skin colour).

| id | {TONE} |
|---|---|
| porcelain | very fair porcelain skin (#F6DCC9) with a cool pink undertone |
| fair | fair skin (#E6BD9C) with a neutral peach undertone |
| light | light skin (#DCAE8A) with a warm undertone |
| beige | light-medium beige skin (#D3A07C) with a neutral undertone |
| warm | medium warm skin (#C99270) with a golden undertone |
| olive | medium olive skin (#B07D58) with a green-golden undertone |
| tan | tan skin (#A06E4C) with a warm undertone |
| bronze | medium-deep bronze skin (#825336) with a warm red-golden undertone |
| mocha | deep mocha-brown skin (#5F3A25) with a warm undertone |
| deep | very deep brown skin (#4E2F1F) with a neutral-red undertone and natural highlights |

### L2-03 Controllo dei trasferimenti — `{g}_bust_face_p02~fair.png`, `{g}_full_base_medium~fair.png` (2)
- Il primo si fa come L2-02, allegando L2-01 p02.
- Il secondo si fa allegando L1-03 `medium`, con "all visible skin (face, neck, arms, legs, feet)".

Servono per T1 e T2. Se i test falliscono: preset × toni (63) e basi × toni (144) con gli stessi prompt.

---

## 5. Lotto 4 — Capelli e barbe

### L4-01 Acconciature — `{g}_bust_hair_{id}.png` (20 per genere; colore sorgente castano medio)
Allegare L1-01 del genere.
```
Edit the attached image. Change ONLY the hair: {HAIR}, in a natural medium brown colour (#5A3C28) with realistic highlights and lowlights. The hairstyle sits naturally on the same head and hairline; long hair falls BEHIND the shoulders, never over the chest; no strands across the eyes. Keep exactly the same person, face, identity, skin tone, clothing, lighting, camera, framing, pose, scale and canvas size.
```
+ [S] + [N] ({ELEMENT} = hair).

| id | m | f |
|---|---|---|
| curls | a short curly top with tight natural curls and shorter sides | chin-length natural curly hair with defined curls |
| long | long straight hair falling behind the shoulders, centre parting | long straight hair falling behind the shoulders, centre parting |
| bun | hair gathered into a neat top bun, short sides | a neat high top bun |
| afro | a rounded natural afro of tightly coiled hair, about 6 cm | a rounded natural afro of tightly coiled hair, about 10 cm |
| locs | shoulder-length locs tied back behind the shoulders | long locs falling behind the shoulders |
| waves | short 360 waves close to the scalp | shoulder-length soft loose waves falling behind the shoulders |
| cornrows | neat straight-back cornrows | neat straight-back cornrows ending behind the neck |
| twists | chin-length two-strand twists | shoulder-length two-strand twists behind the shoulders |
| buzz | an even buzz cut about 6 mm | a short even buzz cut |
| crop / ponytail | a textured crop: short sides, short textured top with a light fringe | a sleek low ponytail, hair pulled back, falling behind the neck |
| slick / bob | slicked-back hair, medium length on top, short sides | a chin-length sleek bob |
| fade / pixie | a skin fade on the sides with a short textured top | a short textured pixie cut |
| quiff / lob | a quiff: voluminous front swept up and back, short sides | a long bob just above the shoulders |
| side-part / braid | a classic side part on the left with short tapered sides | a single braid falling behind the back |
| undercut / box-braids | an undercut: shaved sides, longer top swept back | long box braids gathered behind the shoulders |
| fringe / high-ponytail | a textured fringe falling forward to mid-forehead, above the brows | a high ponytail at the crown |
| taper / low-bun | a short taper cut, slightly longer on top | a low bun at the nape |
| pompadour / half-up | a pompadour with high volume at the front, short sides | half-up hair: the top half tied back, the rest falling behind the shoulders |
| shoulder / shag | shoulder-length straight hair tucked behind the ears, falling behind the shoulders | a layered collarbone-length shag cut with a curtain fringe |
| shaved / bangs | a cleanly shaved head with a smooth scalp (**contains skin: one per tone, via T1 or render**) | curtain bangs with long hair falling behind the shoulders |

`crop`, `slick` (m) e `ponytail` (f) si estraggono prima per differenza dalle vecchie master. Il render resta necessario per avere la sorgente castana.

### L4-02 Riferimenti colore — `{g}_bust_hair_{ref}~{colour}.png` (11 per genere; riferimento m `shoulder`, f `long`)
Allegare L4-01 dello stile di riferimento.
```
Edit the attached image. Change ONLY the hair colour to {COLOUR}, with natural highlights and lowlights. The hairstyle, every strand, the shape and the volume stay exactly the same. Nothing else changes.
```
+ [S] + [N] ({ELEMENT} = hair colour).

| id | {COLOUR} |
|---|---|
| jet | jet black (#0F0E0D) with almost no highlights |
| black | soft natural black (#1E1915) |
| espresso | very dark espresso brown (#2E2019) |
| darkbrown | dark brown (#3D2A1E) |
| chestnut | chestnut brown with a warm red tint (#6E4430) |
| auburn | auburn, a deep copper-red (#7A3A24) |
| copper | bright natural copper red (#9A5232) |
| ash | cool ash blonde (#A08C6E) |
| honey | warm golden honey blonde (#B48A55) |
| platinum | very pale platinum blonde (#DCCFB8) |
| silver | natural silver grey (#A7A6A3) |

Controllo T5 (1 immagine totale): `f_bust_hair_bob~platinum.png`, stesso prompt allegando `f_bust_hair_bob.png`.

### L4-03 Barbe — `m_bust_beard_{id}.png` (10)
Allegare L1-01 m.
```
Edit the attached image. Change ONLY the facial hair: {BEARD}, in a natural medium brown colour (#5A3C28) matching the hair. The face shape, jawline, lips, skin and everything else stay exactly the same.
```
+ [S] + [N] ({ELEMENT} = facial hair).

| id | {BEARD} |
|---|---|
| stubble | an even two-day stubble |
| heavy-stubble | a dense five-day stubble |
| mustache | a neat full moustache only; the rest of the face clean-shaven |
| goatee | a neat goatee on the chin only, no moustache |
| circle | a short circle beard: a moustache joined to a chin beard, clean cheeks |
| van-dyke | a Van Dyke: a pointed chin beard and a separate moustache, clean cheeks |
| short | a short boxed beard about 1 cm long with neat cheek lines |
| corporate | a short corporate beard about 1.5 cm long, very neatly groomed |
| full | a full natural beard about 3 cm long |
| long | a long full beard about 8 cm long, reaching the upper chest |

---

## 6. Lotto 5 — Abbigliamento e accessori

Corporature ancora (piano §2.6): `very-slim`, `medium`, `muscular`, `stocky` (m) o `curvy` (f), `very-full`. Le altre si derivano se T3 passa; altrimenti si producono con gli stessi prompt.

### L5-01 Top — `{g}_bust_top_{id}~{build}.png` e `{g}_full_top_{id}~{build}.png`
Allegare L1-02 (busto) o L1-03 (intera) della corporatura.
```
Edit the attached image. Dress the person in ONLY {TOP}, worn untucked over the same body. The garment fits this body type naturally, with realistic fabric folds and drape; no logos and no text. Nothing else changes: the same body shape, pose, arms, hands, face, hair, skin, lower clothing, bare feet, lighting, framing and canvas.
```
+ [S] + [N] ({ELEMENT} = top garment).

| id | {TOP} (f: "women's cut" dove ha senso) |
|---|---|
| tee | — (L1-04 / L1-05) |
| tank | — (è la base) |
| hoodie | a black technical zip hoodie zipped to the collarbone, hood down behind the neck |
| longsleeve | a fitted black long-sleeve base-layer top |
| oversized-tee | an oversized heavyweight off-white t-shirt with dropped shoulders |
| compression | a black long-sleeve compression top |
| crewneck | a heather-grey crewneck sweatshirt |
| quarter-zip | a navy quarter-zip pullover, zipped to the upper chest |
| henley | an olive-green long-sleeve henley with three buttons |
| polo | a white piqué polo shirt |
| oxford | a light-blue oxford button-down shirt with the sleeves rolled to the forearm |
| track-jacket | a black track jacket zipped to mid-chest with thin white piping |
| bomber | an olive-green bomber jacket, zipped |
| windbreaker | a light stone-beige windbreaker, zipped |
| gilet | a black quilted gilet over a fitted white long-sleeve top |

### L5-02 Pantaloni — `{g}_full_bottom_{id}~{build}.png`
Allegare L1-03 della corporatura.
```
Edit the attached image. Dress the person in ONLY {BOTTOM}, covering the underwear shorts. The garment fits this body type naturally, with realistic folds; no logos. Nothing else changes: the same body, pose, top, bare feet, face, hair, skin, lighting, framing and canvas.
```
+ [S] + [N].

| id | {BOTTOM} |
|---|---|
| joggers / leggings | — (outfit predefinito m / f; l'altro genere lo produce con questo prompt: "black tapered joggers ending at the ankle" / "black high-waist full-length leggings") |
| shorts | loose black training shorts ending just above the knee |
| track-pants | black straight-leg track pants with a thin grey side stripe |
| jeans | mid-blue straight-leg jeans |
| chinos | beige slim-fit chinos |
| cargo | olive cargo pants with side pockets |
| running-shorts | short navy running shorts with a split hem |
| biker-shorts | black mid-thigh biker shorts |
| wide-leg | charcoal wide-leg trousers reaching the floor |

### L5-03 Scarpe — `{g}_full_shoes_{id}.png` (una volta, su `medium`)
Allegare L1-03 `medium`.
```
Edit the attached image. Put ONLY {SHOES} on both feet. Nothing else changes.
```
+ [S] + [N].

| id | {SHOES} |
|---|---|
| trainers | — (outfit predefinito) |
| minimal | white leather minimalist court sneakers |
| high | black high-top sneakers |
| trail | grey and orange trail-running shoes |
| training | black cross-training shoes |
| slip-on | black canvas slip-on shoes |
| boots | brown leather ankle boots |
| slides | black sport slides, with the bare toes visible |

### L5-04 Accessori
Prompt: `Edit the attached image. Add ONLY {ACC}. Nothing else changes.` + [S] + [N].

| id | {ACC} | Riferimento allegato | File |
|---|---|---|---|
| glasses | thin black rectangular optical glasses | L1-01 | `{g}_bust_acc_glasses` |
| sunglasses | black sport sunglasses | L1-01 | `{g}_bust_acc_sunglasses` |
| earrings | small gold stud earrings in both ears | L1-01 | `{g}_bust_acc_earrings` (il raster oggi la chiama `studs`: allineare all'import) |
| earbuds | small white wireless earbuds in both ears | L1-01 | `{g}_bust_acc_earbuds` |
| cap | a plain black baseball cap worn forward | L1-01 | `{g}_bust_acc_cap` |
| beanie | a charcoal knit beanie | L1-01 | `{g}_bust_acc_beanie` |
| headband | a black athletic headband across the forehead | L1-01 | `{g}_bust_acc_headband` |
| bucket-hat | a beige bucket hat | L1-01 | `{g}_bust_acc_bucket-hat` |
| watch | a black sports watch on the left wrist | L1-03 medium | `{g}_full_acc_watch` |
| bracelet | a thin silver bracelet on the right wrist | L1-03 medium | `{g}_full_acc_bracelet` |
| ring | a simple silver ring on the right ring finger | L1-03 medium | `{g}_full_acc_ring` |
| chain | a thin silver curb-chain necklace | L1-02 e L1-03 medium | `{g}_{bust,full}_acc_chain` |
| headphones | black over-ear wireless headphones resting around the neck | L1-02 e L1-03 medium | `{g}_{bust,full}_acc_headphones` |
| backpack | a black minimalist backpack worn on both shoulders, straps visible from the front | L1-02 / L1-03 delle 5 ancore | `{g}_{bust,full}_acc_backpack~{build}` |
| towel | a white gym towel draped over the left shoulder | L1-02 / L1-03 delle 5 ancore | `{g}_{bust,full}_acc_towel~{build}` |

---

## 7. Lotto 6 — Animazioni

### L6-01 Occhi chiusi — `{g}_bust_eyesclosed_{pNN}.png` + `.json` (8 per genere: p01 e L2-01)
Allegare la testa del preset nel tono master.
```
Edit the attached image. Change ONLY the eyes: both eyes gently closed, relaxed eyelids, lashes visible. Nothing else changes.
```
+ [S] + [N].

Il `.json` contiene `{"when": {"face":…,"eyes":…,"brows":…,"nose":…,"lips":…,"skin":"<tono master>"}}` con la tupla del preset in `face-presets.ts`. Gli altri toni arrivano per T1, altrimenti con un render per tono.

Respiro: nessuna immagine (sollevamento rigido, già attivo). Nessuna rotazione a 360°.

## 8. Conteggi
Vedi `AVATAR_INCLUSIVE_PLAN.md` §2.8:
- lancio ricco ≈ 366;
- catalogo completo ≈ 625 se T1–T5 passano, ≈ 2.000 se falliscono.
