# EVOLV — Avatar Asset Manifest (v0.3)

> Per la generazione con ChatGPT (fase 1, 46 immagini con coordinate, prompt e compatibilità) vedi `AVATAR_AI_ASSET_LIST.md`.

Lista precisa degli asset da produrre per portare l'avatar 2.5D al livello dell'illustrazione di riferimento, e regole tecniche per importarli nel motore (`AVATAR_ENGINE.md`).

**Stato attuale:** tutte le parti della v1 sono **generate in codice** come vettori parametrici. Questo manifest descrive come un illustratore può sostituirle o arricchirle parte per parte, senza cambiare formato JSON, rig o UI.

## 1. Specifiche comuni (obbligatorie)
| Voce | Regola |
|---|---|
| Tela | 1000 × 2000 unità per ogni livello del corpo intero. Le parti della testa si disegnano nello **spazio testa** (stessa tela, testa di riferimento maschile a scala 1) |
| Origine | In alto a sinistra. Asse centrale `x = 500`, suolo `y = 1938` (pianta del piede) |
| Formato master | SVG con soli path e gradienti (niente testo, filtri, immagini incorporate o `<use>` esterni) |
| Formato di fallback | PNG o WebP con trasparenza, 2× (2000 × 4000), premoltiplicato, sRGB. Per mobile anche un atlas WebP a 1× |
| Colore | Le parti tintabili si consegnano in **grigio neutro**: un livello base in tinta piatta più ombre e luci separate in nero/bianco con alpha. Mai il colore finale "cotto" nella parte |
| Luce | Chiave in alto a sinistra (circa 45°), riempimento debole, bordo freddo a destra (#d9e2ff, max 20%) |
| Trasparenza | Bordi antialiasati e nessun alone; margine minimo di 8 unità attorno alla parte |
| Ancore | Ogni parte dichiara le proprie ancore in `meta.json` (vedi §4) |
| Pose standard | `front_idle` (v1). Future: `three_quarter_L/R`, `side_L/R`, `back`, `seated_front`, `seated_side`, `lying` |
| Nomi file | `{categoria}_{id}_{genere|u}_{vista}_{livello}.svg`, es. `hair_ponytail_f_front_back.svg`, `top_hoodie_u_front_sleeveL.svg` |

## 2. Ordine dei livelli e rig (da rispettare)

> Avatar raster (illustrato, dicembre 2026): l'ordine dei livelli per la figura intera è `RASTER_LAYER_ORDER` in `src/avatar-engine/asset-schema.ts`; le immagini da produrre sono in `AVATAR_ASSET_PRODUCTION_LIST.md`.
`shadow → hairBack → arms → torso → legs → shoes → bottom → top → bodyAcc → ears → head → eyes → lidL → lidR → brows → nose → lips → beard → hairFront → headAcc`

Rig:
- `root` (corpo);
- `upper` (busto e braccia, respiro attorno a waist `[500,940]`);
- `head` (pivot collo `[500,452]`);
- `lidL`/`lidR` (pivot sopra la palpebra).

Una parte che attraversa due rig si consegna divisa: per esempio cappuccio e corpo della felpa vanno in `top`, i capelli in `hairBack` + `hairFront`.

## 3. Lista asset — vista frontale (`front_idle`)
Legenda: **v1** = già presente nel motore (procedurale), **T** = target del catalogo dal brief.

### Basi e morfologia
| Asset | v1 | T | File per voce | Note |
|---|---|---|---|---|
| Base corpo uomo / donna | 2 | 2 | `body_base_{m,f}_front_{arms,torso,legs}.svg` | Nudo neutro in grigio, con mani e piedi |
| Corporature | 4 | 8 | `build_{id}_{m,f}.json` | **Solo parametri** (vedi `BUILDS`), nessun disegno; i capi si adattano |
| Forme del volto | 6 | 12 | `face_{id}.json` + opzionale `face_{id}_shading.svg` | Parametri; lo shading facoltativo migliora la resa |
| Orecchie | 3 | 3 | `ears_{id}_front.svg` | Sinistra e destra speculari, ancora `earL/earR` |
| Forme occhi | 5 | 10 | `eyes_{id}_front_{opening,lid,crease}.svg` | Apertura = clip dell'iride; palpebra separata per il blink |
| Colori occhi | 12 | 12 | — | Tinte |
| Sopracciglia | 5 | 10 | `brows_{id}_front.svg` | Tintabili (colore capelli) |
| Nasi | 5 | 10 | `nose_{id}_front.svg` | Solo ombre/luci neutre sul colore della pelle |
| Labbra | 5 | 10 | `lips_{id}_front_{upper,lower}.svg` + varianti `smile`, `focused` | Per le espressioni servono keypose |
| Carnagioni | 15 | 15 | — | Tinte |

### Capelli e barba
| Asset | v1 | T | File | Note |
|---|---|---|---|---|
| Acconciature uomo | 5 (crop, slick, buzz, curls, long) + bun | 30 | `hair_{id}_m_front_{back,front}.svg` | `back` dietro la testa, `front` sopra la fronte; ciocche come path separati in un gruppo `strands` (riducibile con il LOD) |
| Acconciature donna | 5 (ponytail, bob, long, curls, bun) | 30 | `hair_{id}_f_front_{back,front}.svg` | Idem |
| Colori capelli | 15 | 15 | — | Tinte |
| Barbe e baffi | 5 (+ nessuna) | 15 | `beard_{id}_m_front.svg` | Clip sulla zona barba; stubble come texture a bassa opacità |

### Abbigliamento (unisex se possibile, con varianti `f` dove il taglio cambia)
| Asset | v1 | T | Livelli per voce |
|---|---|---|---|
| Top | 4 (tee, hoodie, tank, longsleeve) | 30 | `body`, `sleeveL`, `sleeveR`, `collar`/`hood`, `folds` (ombre neutre) |
| Bottom | 3 (joggers, shorts, leggings) | 20 | `legL`, `legR`, `pelvis`, `waistband`, `folds` |
| Scarpe | 3 (runner, court, high-top) | 20 | `shoeL`, `shoeR`, `sole` (non tintato), `laces` |
| Accessori | 5 (watch, glasses, chain, studs, headphones) | 30 | Ognuno con ancora propria (`wristL`, `eyes`, `neck`, `earL/R`, `head`) |

Regole di compatibilità:
- `hoodie` nasconde la catena;
- `headphones` con `bun` va spostata (ancora `head.top`);
- `glasses` sopra `hairFront` solo per le frange corte;
- gonne e capi lunghi coprono `legs` e richiedono `bottom = none`;
- barba solo sulla base `m`.

Queste regole vanno espresse in `catalog.ts` (`genders`) e in `sanitize()`.

## 4. `meta.json` per parte
```json
{
  "id": "hair_ponytail",
  "gender": "f",
  "view": "front",
  "layer": ["hairBack", "hairFront"],
  "rig": "head",
  "anchors": { "pivot": [500, 452], "hairline": [500, 220] },
  "tint": "hairColor",
  "lod": { "low": "omit:strands" },
  "compat": { "hideWith": [], "requires": [] },
  "license": "commissioned, EVOLV exclusive"
}
```

## 5. Pipeline di import (da implementare quando arrivano gli asset)
1. **Validazione** (script Node): viewBox corretto, nessun elemento proibito, ancore presenti, nomi conformi, solo grigi nelle parti tintabili.
2. **Ottimizzazione**: SVGO con precisione di 1 decimale, unione dei path statici; i gruppi `strands` si mantengono separati.
3. **Conversione**: SVG → `Shape[]` (stringhe di path e gradienti), la stessa struttura che oggi producono i generatori procedurali. Il generatore di una parte viene sostituito da un lookup.
4. **Fallback raster**: PNG/WebP 2× e atlas mobile, solo se una parte supera circa 400 path.
5. **Test**: snapshot `toSvgString`, test "nessuna opzione è un no-op", controllo visivo nella griglia di confronto (`docs/screenshots`).

## 6. Viste e animazioni future (asset aggiuntivi)
| Funzione | Asset necessari |
|---|---|
| Rotazione (non 360° continuo) | Set completo per `three_quarter_L/R`, `side_L/R`, `back`: ogni parte delle tabelle §3 × 5 viste. La rotazione è un cambio di set con dissolvenza breve, mai una deformazione finta |
| Camminata e corsa | Vista laterale + arti divisi in segmenti (coscia, polpaccio, piede; braccio, avambraccio, mano) con pivot ai giunti; 4 keypose per il ciclo (contact, down, pass, up) |
| Allenamento | Keypose per esercizio (squat, press, curl): 3–5 pose ciascuno |
| Lettura e studio | Base seduta frontale e laterale; props libro, laptop, quaderno; keypose testa bassa |
| Meditazione | Base a gambe incrociate; palpebre chiuse (preset del lid) |
| Riposo | Base distesa o reclinata |
| Espressioni | Keypose bocca (5) e sopracciglia (5) per base |

## 7. Priorità di produzione consigliata
1. Volto uomo e donna (shading, occhi, nasi, labbra): è il punto che decide la percezione di qualità.
2. 6 acconciature per genere, con ciocche illustrate.
3. Felpa, t-shirt, canotta, jogger, leggings, runner in stile EVOLV (nero, tono su tono).
4. Mani (3 pose: rilassata, pugno, presa).
5. Vista ¾ e laterale per walk/run.
