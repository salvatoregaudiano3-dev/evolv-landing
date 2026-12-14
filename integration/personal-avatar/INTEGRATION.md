# EVOLV — Personal AI Avatar V1: integration instructions (for the implementing agent)

Approved by the owner: the style and the experience of Personal AI Avatar V1 (preview
https://claude.ai/artifact/9RY78rmzwmZtT6qifu81f1). Do NOT redesign the avatar, the flow or the palette.

**Hard rules**
- Commercial AI generation stays OFF. Never set `EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED`, never deploy a backend
  with `EVOLV_AI_AUTHORIZED=1`, never add an external AI API, until the owner authorizes it in writing.
- No paid service, no new dependency, no remote database change (the personal avatar lives on the device only).
- Do not touch the catalog engine (`src/avatar/engine.ts`, `v6/*`, `@evolv/avatar-engine`): the personal avatar is a
  separate renderer. Work on a branch; no merge to main without the owner's approval.

Package root: `integration/personal-avatar/` in the evolv-landing repo, branch `claude/evolv-personal-ai-avatar-v1`.
Paths below are relative to the evolv-app repo. Verified against evolv-app RC3 (commit 48188f9) in an isolated copy:
`tsc` 0 new errors, app vitest suite identical before/after (pre-existing failures only), 20/20 package tests.

## 1. Copy the new files (no edits needed)
```
apps/mobile/src/avatar/personal/            types, errors, provider, flags, compat, quota, storage, store, generator,
                                            framing, photoCheck, index, runtime, usePersonalAvatar, storage.native,
                                            demoAssets (generated), providers/{demo,disabled,remote}, personal.test.ts
apps/mobile/src/components/avatar/personal/PersonalAvatarImage.tsx
apps/mobile/src/features/personal-avatar/PersonalAvatarFlow.tsx, PersonalAvatarEditorPanel.tsx
apps/mobile/src/app/personal-avatar.tsx     route /personal-avatar
apps/mobile/assets/personal-avatar-demo/    6 × (photo.jpg, bust.webp, full.webp), 1.2 MB, synthetic people
```
`cp -r integration/personal-avatar/apps/mobile/. <evolv-app>/apps/mobile/`

## 2. Apply the patch to 4 existing files
`git apply integration/personal-avatar/patches/rc3-existing-files.diff` (checked with `git apply --check` on RC3).
- `components/AvatarView.tsx`: optional `personal` prop → `PersonalAvatarImage` instead of the catalog layers.
- `components/AvatarStage.tsx`: reads `usePersonalAvatar()` itself (the stage always shows the user's avatar); the
  approved breathing and halo apply unchanged; `personal={null}` forces the catalog art.
- `features/entry/AvatarEditor.tsx` (`EditorStage`): every framing is illustrated with a personal avatar.
- `app/avatar.tsx`: with a personal avatar, the catalog controls and Save are replaced by `PersonalAvatarEditorPanel`
  (Rigenera / Elimina). The stored catalog config is untouched: deleting the personal avatar brings it back.

## 3. Wire the entry points (small edits, keep the existing style)
Guard every entry with `personalAvatarConfig.enabled` (`@/avatar/personal/flags`): with the flag off the app must be
byte-for-byte the RC3 app in behaviour.
1. Avatar screen (`app/avatar.tsx`), no personal avatar: a secondary button "Crea dalla tua foto" → `/personal-avatar`.
2. `AvatarStage` `onCreate` callers (Home, Futures, Future Self hero): when enabled, route to `/personal-avatar`.
3. Onboarding avatar step (`app/avatar.tsx?onboarding=1`): offer "Crea dalla tua foto" first; "Skip" stays.
4. `AvatarView` call sites that show the USER's avatar must pass `personal={usePersonalAvatar()}`:
   `components/EvolutionHeader.tsx:59`, `components/QuoteCard.tsx:61`, `app/settings.tsx:155`,
   `features/future-self/FuturesView.tsx:91`, `features/widgets/WidgetAvatarHost.tsx:92` (and re-capture the widget
   picture when the personal avatar changes). Do NOT pass it in `OnboardingVisuals` (a default sample, not the user).
6. `AvatarStage` used with SAMPLE configs must opt out with `personal={null}`: `app/gallery.tsx` (lines 171, 209, 590,
   610) and `app/premium-motion-lab.tsx` if it ever uses the stage. `CelebrationOverlay` shows the user: leave it.
5. Remote provider token (only when authorized later): `personalAvatarRuntime(getToken)` with the Supabase session.

## 4. Behaviour to keep (all implemented and unit-tested)
- One job at a time; phases queued → checking → generating_bust → generating_full → finishing → done.
- Consent required (versioned text `CONSENT_TEXT_VERSION`); the prepared photo is deleted on done, failure and cancel.
- Photo: picked/taken through the app's existing food-scan glue (`photoPicker`, `photoProcessor.reencode`,
  `photoSanitiser` + independent `isClean` re-check): long side 1024, JPEG, no EXIF/GPS/XMP/ICC.
- Retries: transient errors ×3 with backoff 1/2/4 s; overall timeout 4 min (provider job cancelled).
- Limits (commercial providers only): 3/day, 10/30 days, 30 s cooldown; a refused or rejected photo does not count.
  The backend enforces the same (contract).
- Cancel: "Annulla" stops polling and cancels the provider job. Regenerate replaces the avatar and deletes the old files.
  Delete removes record and files.
- Demo mode (`EXPO_PUBLIC_PERSONAL_AVATAR=1`, provider default `demo`): the six approved avatars, real phases, ~6 s,
  no network, no AI.
- 2.5D: `PersonalAvatarIdle` = the approved `AvatarIdle` (breathing + ≤6° parallax tilt, still with Reduce Motion);
  `AvatarStage` breathing unchanged.
- Catalog compatibility (`compat.ts`): all appearance controls disabled with a personal avatar; no build switching;
  views face/bust/full only.

## 5. Flags
| Variable | Default | Meaning |
|---|---|---|
| `EXPO_PUBLIC_PERSONAL_AVATAR` | unset (OFF) | `1` shows the flow and bundles the demo pack |
| `EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER` | `demo` | `remote` only after authorization |
| `EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED` | unset | must stay unset |
| `EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT` | unset | https only |

## 6. Copy (Italian, approved) — keep as is
Steps: "Upload your photo", "Photo quality check", "Creating your avatar", "Meet your avatar", "Begin your evolution";
actions "Più tardi", "Continua senza avatar", "Conferma", "Rigenera", "Inizia", "Elimina avatar"; consent text in
`provider.ts`; error and issue texts in `errors.ts`.

## 7. Verification you must run (and report honestly)
1. `npm run typecheck` and `npm test` in apps/mobile: no new errors/failures vs. main.
2. Bundle guard: web export with the flag OFF → no `personal-avatar-demo` asset in the bundle; with it ON → present
   (extend `scripts/avatar-v6-bundle-check.cjs` or grep the export).
3. Web export with `EXPO_PUBLIC_PERSONAL_AVATAR=1`: screenshots at 390×844 of the 5 screens, Home with the personal
   bust, avatar screen (bust/full/face), Reduce Motion on/off. Compare with the approved preview.
4. Device (iOS + Android): camera and library pick, permission denied path, photo file gone from cache after done /
   cancel / failure, app killed during "Creating" (restart = clean state, nothing half-stored), delete avatar.
Items not verified in this package: React Native rendering (no device/web export was run), `storage.native.ts`
(expo-file-system / manipulator calls), widget capture with a personal avatar.

## 8. Backend (not to deploy now)
`PROVIDER_CONTRACT.md` + `scripts/avatar/personal/server_reference.py` (reference, stdlib) +
`test_server_contract.py` (14/14 with the fake backend). Production needs the real auth, a persistent queue, a GPU
worker or an authorized API, and the owner's authorization.
