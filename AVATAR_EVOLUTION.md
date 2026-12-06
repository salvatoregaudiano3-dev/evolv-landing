# EVOLV — Evoluzione e animazione dell'avatar

Moduli: `src/avatar-engine/evolution.ts`, `src/avatar-engine/transitions.ts`, `src/avatar-engine/animation.ts` (sezione "raster idle").
Test: `tests/avatar-evolution.test.ts`, `tests/avatar-animation.test.ts`. Tutto puro TypeScript, senza DOM, senza orologio né casualità: gli input arrivano dall'app.

Stato delle verifiche: la tabella degli stadi di default coincide con `AVATAR_STAGES` di `packages/gamification/src/levels.ts` dell'app (branch `integration/redesign-v2`, verificata dal QA indipendente: soglie 1/5/12/25/40, stessi titoli). L'app marca quelle soglie come scelte di design in attesa del committente. Nota di prodotto: il commit e70c814 dell'app ("Copy: do not promise an avatar that changes with progress") è coerente con la regola di questo documento: nessuna trasformazione fisica automatica.

## 1. Principi vincolanti

1. **Il fisico non cambia mai da solo.** La corporatura (`build`) è una scelta di personalizzazione dell'utente. `EvolutionState` non ha alcun campo corporeo; `PHYSIQUE_POLICY = { automatic: false, source: "user-choice" }`; `equipUnlockedAccessory` può toccare solo `accessories`. Coperto dai test.
2. **Nessun downgrade punitivo.** Lo stadio non scende mai sotto il picco già raggiunto (`memory.peakStage`), così come postura, ambiente e badge. Giorni saltati e streak interrotte non costano nulla (coerente con l'XP mai negativo dell'app).
3. **Il riposo conta in positivo.** Giorno di riposo registrato o freeze = giorno "attivo" ai fini della freschezza; i giorni di riposo aggiungono fino a +0,1 al momentum.
4. **L'inattività attenua solo l'ambiente**, con dolcezza e in modo reversibile: 2 giorni di tolleranza, poi una dissolvenza lineare fino al 60 % dell'aura in 14 giorni. È una funzione degli input correnti: un solo check-in ripristina tutto.
5. **I dati mancanti non penalizzano**: un segnale `null` viene escluso, non contato come zero.
6. **Le immagini sono illustrazione motivazionale**, mai una previsione del corpo o della salute.

## 2. I 5 stadi

| Stadio | Titolo (UI, inglese) | `minLevel` (= `AVATAR_STAGES` dell’app, integration/redesign-v2) | Postura base | Aura base | Ambiente |
|---|---|---|---|---|---|
| 1 | Day One | 1 | relaxed | 0,10 | tier 0 — stanza neutra |
| 2 | Finding Rhythm | 5 | relaxed/open | 0,25 | tier 1 — interno luminoso |
| 3 | Building | 12 | open | 0,45 | tier 2 — terrazza/parco |
| 4 | Established | 25 | confident | 0,65 | tier 3 — rooftop al tramonto |
| 5 | Evolved | 40 | confident/proud | 0,85 | tier 4 — panorama "golden hour" |

Lo stadio deriva dal livello (`stageForLevel`), allineato a `AvatarStage = { stage: 1..5; title; minLevel }`. Se l'app passa la sua tabella (`opts.stages`), quella ha la precedenza.

## 3. Dimensioni dell'evoluzione (indipendenti, disattivabili)

| Dimensione | Cosa mostra | Cosa NON fa |
|---|---|---|
| `posture` | 4 pose di sicurezza: relaxed → open → confident → proud | non cambia proporzioni o massa |
| `expression` | suggerimento tra le espressioni del catalogo: `smile` (attivo da ≤1 giorno), `focused` (obiettivo attivo), `neutral` | mai tristi/deluse; la scelta dell'utente in `config.expression` resta prioritaria |
| `ambient` | aura/rim light, calore della luce, tinta del tema | è l'unica che si attenua con l'inattività |
| `environment` | sfondo per tier 0–4 (stadio + ricompense "environment") | — |
| `outfit` | ricompense sbloccate con disponibilità onesta | un oggetto `planned` è "coming soon", mai renderizzato |
| `badges` | badge streak 7/30/100/365 (sulla streak più lunga), "goal-finisher", achievement, titolo | non vengono mai rimossi |

**Personalizzazione** (`EvolutionPrefs`): `enabled` (opt-out totale: progresso salvato, effetti spenti), `dimensions` (mostra/nascondi singole dimensioni), `goalTheme` (`balanced` → dawn, `strength` → ember, `endurance` → tide, `mind` → dusk, `rest` → moon, `learning` → paper; cambia solo la tinta). Non esiste un'opzione "fisico automatico".

## 4. Mappa input → visual

| Input (contratto app) | Effetto |
|---|---|
| `LevelState.level` | stadio (picco), avanzamento nello stadio, aura base, ambiente |
| `Streak.longest` / `current` (freeze inclusi) | postura (soglie 7/30 giorni), badge streak; `current/30` nel momentum |
| `PeriodSummary.habitCompletionRate` (settimana) | momentum → piccolo extra di aura (max +0,1) |
| `RecoverySnapshot.inputs.consistency` (regolarità sonno) | momentum (descrittivo, non medico) |
| `restDaysLast7` *(CONTRACT-REQUEST)* | momentum, solo in positivo |
| `GoalView.progress` medio, goal attivi/completati | momentum, espressione `focused`, badge "goal-finisher" |
| `daysSinceLastCheckIn` *(CONTRACT-REQUEST)* | freschezza ambientale (attenuazione reversibile), espressione `smile` |
| `RewardDefinition` + `UserReward` | sblocchi (equippable / coming-soon / locked con condizione), ambiente, titolo |
| `UserAchievement` | badge |

## 5. Transizioni (`transitions.ts`)

`buildTransition(A, B, opts)` → timeline di tracce indipendenti dal renderer; `sampleTransition(tl, t)` → opacità per layer, postura continua, aura, calore, mix della tinta, mix dell'ambiente, impulso di level-up.

- **Crossfade per chiave di layer**: stessa chiave e stessa immagine → `hold`; immagine cambiata → `out` + `in` nello stesso slot (l'entrante subito sopra l'uscente: nessun "buco", somma delle opacità ≥ 1); layer nuovi → fade-in; layer rimossi → fade-out.
- **Ordine z fisso** per tutta la transizione: unione degli slot ordinata secondo lo z del look B; gli slot presenti solo in A restano dopo il layer che li precedeva.
- **Durate**: 1,6 s (2,4 s con level-up); crossfade 0,5 s con easing cubic in-out, da 0,4 s (da 1,0 s con level-up, al picco dell'impulso). Ambiente/tinta su tutta la durata.
- **Momento di level-up**: solo se lo stadio aumenta; impulso sinusoidale 0→1→0 tra 0,4 s e 1,8 s (glow/aura, eventuale particellare a cura del renderer).
- **Riduzione del movimento**: `fade` → un'unica dissolvenza lineare di 0,2 s, nessun impulso; `instant` → stato finale a t = 0.
- Garanzie testate: deterministico, valori limitati, monotonia per traccia, z-order costante, clamp oltre la durata.

## 6. Animazione idle (raster)

| Clip | Stato | Note |
|---|---|---|
| Respirazione (scala verticale dell'intera figura) | **ready** | come `rasterRigMatrices` ma con fase per seed |
| Spostamento del peso (±1,2 px, ±0,25°, pivot al bordo inferiore) | **ready** | muove tutta la figura: oggi tutti i layer raster stanno sul rig `upper` |
| Blink con overlay "occhi chiusi" | **ready** (per look) | attivo solo se esiste l'overlay QA-approvato (`RasterResult.blink`); oggi nessun overlay consegnato → il clip non fa nulla |
| Oscillazione della testa | **planned** | serve un layer testa separato con pivot del collo |
| Blink a chiusura parziale delle palpebre | **planned** | servono layer palpebre separati |

Campionamento puro di `(t, seed)`: indipendente dal frame-rate, limitato (`IDLE_BOUNDS`), riposo con riduzione del movimento. Blink: uno per slot di 4 s con inizio jitterato di 1,5 s (intervalli 2,5–5,5 s), ~15 % doppi, chiusura 0,12 s; seed diversi desincronizzano più avatar sullo stesso schermo. `rasterIdleMatrices` restituisce le matrici per rig (layout Mat2D); senza layer testa, `head = upper`.

## 7. Asset da produrre (lista per la produzione)

Nessun asset è stato generato. Id proposti (per genere `m`/`f` e vista `bust`/`full` dove indicato):

- **Ambienti per stadio**: `env_stage1_room`, `env_stage2_interior`, `env_stage3_park`, `env_stage4_rooftop`, `env_stage5_goldenhour` (sfondo; varianti per tinta opzionali).
- **Lastre aura/rim light**: `aura_plate_{bust,full}` (in scala di grigi, colorata in runtime con la tinta) + `aura_levelup_burst`.
- **Varianti di postura** per corporatura e vista: `posture_{relaxed,open,confident,proud}_{slim,athletic,muscular,solid}_{m,f}_{bust,full}` (stessa corporatura scelta dall'utente: la postura non altera il fisico).
- **Overlay occhi chiusi** per look: `eyes_closed_<eyes>_<skin>` (già previsti dalla pipeline, oggi nessuno consegnato).
- **Layer separati (planned)**: `head_<look>_{bust,full}` con pivot collo; `lid_upper_{L,R}_<eyes>_<skin>`.
- **Ricompense ambiente/oggetti**: un asset per ogni `RewardDefinition` di tipo `environment` o `avatar-item` con disponibilità `planned`.

## 8. Regole di copy (UI in inglese)

- Etichetta obbligatoria vicino all'avatar evoluto: *"Motivational illustration — your avatar reflects your consistency, not your body."*
- Mai "you will look like…", promesse di peso/grasso/tonicità, "your future body", garanzie, linguaggio medico (cura/diagnosi), né colpevolizzazione ("you failed", "you lost").
- Il riposo si presenta come parte del piano; il ritorno dopo una pausa come "nothing was lost".
- `EVOLUTION_COPY` contiene le stringhe approvate; `FORBIDDEN_COPY` / `copyViolations()` va riusato nella revisione dei testi dell'app.
- Nota: la sezione `Timeline` della landing (`src/components/sections/Timeline.tsx`, non di mia competenza) mostra oggi la corporatura che cambia da `lean` a `strong` con i giorni: è in contrasto con la regola 1 e andrebbe rivista dal responsabile.

## 9. Richieste di contratto per l'app (Fable)

1. **Tabella `AvatarStage[]` ufficiale** esportata da `packages/gamification` (con i `minLevel` della curva reale), da passare come `opts.stages`.
2. **`daysSinceLastCheckIn`** (o `lastCheckInDate`) che consideri attività, abitudini, giorni di riposo e giorni coperti da freeze, calcolato nel fuso dell'utente.
3. **Giorno di riposo come record** (es. `RestDay` o `HabitOutcome` "rest") e aggregato `restDaysLast7`.
4. **Persistenza delle preferenze** `EvolutionPrefs` (opt-out, dimensioni, tema) accanto ad `AvatarRecord`, fuori da `AvatarConfigV1` (forma vincolante).
5. **Persistenza della memoria** `EvolutionMemory` (`peakStage`, `peakPosture`) per garantire il non-downgrade anche se voci del ledger vengono annullate (`voidedAt`).
6. **Evento di level-up/stage-up** (`AwardOutcome.levelBefore/levelAfter` già esiste) per avviare la transizione con lo stato precedente e quello nuovo.
7. Conferma che `RewardDefinition.availability` resti allineata allo stato reale degli asset raster (illustrated/vector/planned).
