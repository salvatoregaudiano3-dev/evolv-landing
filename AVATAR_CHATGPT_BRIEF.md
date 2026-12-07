# EVOLV — Brief per ChatGPT: primo lotto di immagini avatar (P0, 8 immagini)

Pronto da incollare. Lista completa (34 + 193 + ~1.500), soglie e regole: [`AVATAR_ASSET_PRODUCTION_LIST.md`](AVATAR_ASSET_PRODUCTION_LIST.md).
Le specifiche qui sotto sono un estratto della lista, nell'ordine di consegna consigliato.

## Come procedere (per ogni immagine)

1. **Una chat per immagine.** Allega la master indicata e incolla il prompt **così com'è**. Le modifiche in serie nella stessa chat fanno derivare il volto.
2. Chiedi **sfondo trasparente** e la **stessa misura della master** (busto 1024 × 1536, figura intera 1024 × 2048).
3. Scarica in PNG e **rinomina esattamente** come indicato. Il nome decide dove finisce il livello.
4. Raccogli i file in una cartella o in uno zip e, prima dell'import, controlla con:
   `python3 -I scripts/avatar/import_batch.py --from <zip> --dry-run`.
   - Gli errori di misura o di sfondo e il QA geometrico (volto cambiato, spalle, riscalatura) vengono segnalati con il motivo.
   - Un'immagine scartata si rigenera; non si corregge a mano.
5. Guarda ogni immagine accanto alla master. Il QA misura la geometria, non l'identità.

Master da allegare: `art/avatar/masters/m_bust_master.webp` (uomo) e `art/avatar/masters/f_bust_master.webp` (donna).

**Negative da aggiungere in fondo a ogni prompt** (sostituisci {ELEMENT}):
```
Avoid: cartoon, anime, comic, 3d render, plastic or glossy skin, airbrushed, deformed hands, logo, text, watermark, head tilt, turned head, three-quarter view, cropped head, cropped feet, different person, different face, changed hairline, changed lighting, changed camera, zoom, background gradient, floor, shadows on the background, any difference from the attached image outside the {ELEMENT}.
```

---

### 1. `m_full_master.png` — figura intera uomo (sblocca la vista Full)
Allegare `m_bust_master.webp`. Tela **1024 × 2048**.
```
Create a full-body image of the SAME man as the attached bust portrait: same face, same identity, same short hair, same stubble, same skin tone, same warm key light from upper left, soft fill from the right, cool rim light from behind right. Photorealistic illustrated digital painting, exactly the style of the attached image. Strict front view, standing straight, head level, arms relaxed slightly away from the body, feet hip-width apart. Black fitted crew-neck performance t-shirt, black tapered joggers, white minimalist running shoes. Whole body visible with margin above the head and below the feet, centred. Canvas 1024 x 2048 portrait. Transparent background.
```

### 2. `f_full_master.png` — figura intera donna
Allegare `f_bust_master.webp`. Stesso prompt del n. 1, con queste sostituzioni:
- `man` → `woman`;
- `same short hair, same stubble` → `same ponytail`;
- `black tapered joggers` → `black high-waist leggings`.

### 3. `m_bust_eyesclosed_base.png` — battito di ciglia uomo
Allegare `m_bust_master.webp`. Tela 1024 × 1536.
```
Edit the attached image. Change ONLY the eyes: both eyes gently closed, relaxed eyelids, lashes visible. Keep exactly the same person, face, identity, skin tone, lighting, camera, framing, pose, scale and canvas size. Photorealistic illustrated digital painting matching the attached image. Transparent background.
```
Accanto all'immagine va il file `m_bust_eyesclosed_base.json` con questo contenuto:
```
{"when": {"face":"oval","eyes":"almond","brows":"straight","nose":"straight","lips":"balanced","skin":"#C99270"}}
```

### 4. `f_bust_eyesclosed_base.png` — battito di ciglia donna
Allegare `f_bust_master.webp`. Stesso prompt del n. 3. Accanto all'immagine va il file `f_bust_eyesclosed_base.json`:
```
{"when": {"face":"heart","eyes":"almond","brows":"soft","nose":"narrow","lips":"full","skin":"#D3A07C"}}
```

### 5. `f_bust_top_tank.png` — top sportivo donna (sostituisce la versione `needs-fix`)
Allegare `f_bust_master.webp`.
```
Edit the attached image. Change ONLY the t-shirt: a black athletic sports bra with wide straps; soft natural anatomy of neck, collarbones and shoulders, no hard straight lines across the skin. Keep exactly the same person, face, identity, skin tone, hair, lighting, camera, framing, pose, scale and canvas size. Photorealistic illustrated digital painting matching the attached image. Transparent background.
```
Prima dell'import va rimossa la riga `f top:tank` da `scripts/avatar/parts.json`.

### 6. `f_bust_top_hoodie.png` — felpa donna
Allegare `f_bust_master.webp`. Stesso schema del n. 5, con t-shirt → `a black technical zip hoodie, zipped to the collarbone, hood down behind the neck, no logos`.

### 7. `f_bust_hair_bob.png` — caschetto
Allegare `f_bust_master.webp`.
```
Edit the attached image. Change ONLY the hair: a chin-length sleek dark brown bob, same hair colour as the attached image, hairline unchanged, no strands over the eyes. Keep exactly the same person, face, identity, skin tone, t-shirt, lighting, camera, framing, pose, scale and canvas size. Photorealistic illustrated digital painting matching the attached image. Transparent background.
```

### 8. `f_bust_hair_long.png` — capelli lunghi
Allegare `f_bust_master.webp`. Come il n. 7, con hair → `long straight dark brown hair falling behind the shoulders, centre parting, same colour as the attached image, ears partly covered`.

---

## Cosa sblocca questo lotto

| Immagini | Effetto nell'editor | Note |
|---|---|---|
| 1–2 | vista **Full** abilitata | [Probabile] serve una prima taratura delle ancore del corpo all'arrivo dell'immagine |
| 3–4 | battito di ciglia sulla master | [Certo] il motore e `RasterAvatar` lo gestiscono già |
| 5–8 | donna da 8 a 12 opzioni funzionanti | `long`: la parte posteriore va in staging finché la maschera `hairBack` non è tarata |

## Lotti successivi

Seguono i toni della pelle (`{g}_bust_master_{fair,tan,deep}`) e i preset volto `p02`–`p04`.
- Prompt, colori e nomi sono nel §5 di `AVATAR_ASSET_PRODUCTION_LIST.md`.
- Poi P1 (§6), con le acconciature, i colori capelli, i capi e gli accessori che mancano.
- Non vanno generati il colore degli occhi (è derivato) né gli occhi, il naso e le labbra separati: la separazione delle caratteristiche del volto è stata misurata e respinta, al loro posto si usano i preset.
