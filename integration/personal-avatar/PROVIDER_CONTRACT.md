# Personal AI Avatar — provider contract v1

The app talks to ONE backend contract. The model or vendor behind it (local FLUX.2 klein on our GPU, another
open model, an external API) is a `Backend` on the server (`scripts/avatar/personal/server_reference.py`) and never
changes the app. Reference implementation + contract test: `server_reference.py`, `test_server_contract.py` (14/14).

## Locks (both required before any commercial generation)
1. Server: `EVOLV_AI_AUTHORIZED=1`. Without it `POST /jobs` answers **403** → the app shows "not active yet".
2. App build: `EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER=remote` + `EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED=1` +
   `EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT=https://…`. Otherwise the provider is `disabled` (or `demo`).

Today both stay OFF (no authorization given).

## Endpoints (base `…/v1/personal-avatar`, `Authorization: Bearer <Supabase JWT>`)
| Method | Path | Answer |
|---|---|---|
| POST | `/jobs` multipart: `photo` (JPEG, metadata stripped on device), `consent` (JSON `{given:true, at, textVersion}`), `build?` (`slim|medium|athletic|full`) | 202 `{jobId}` · 400 consent/photo missing · 401 · 403 disabled · 413 too large · 422 `{issues[]}` photo rejected · 429 + `Retry-After` (s) |
| GET | `/jobs/{id}` | `{jobId, phase, progress?, error?, result?}` ; phase ∈ queued, checking, generating_bust, generating_full, finishing, done, failed, cancelled |
| POST | `/jobs/{id}/cancel` | 200 (a queued job is dropped at once; a running one stops at the next step) |
| DELETE | `/jobs/{id}` | 200: outputs and every trace of the job removed (the app calls it after downloading) |

`result` = `{ manifest, bustUrl, fullUrl, build: "neutral"|"declared" }`. `manifest` = `avatar.json` from the pipeline:
`{schema:"evolv.personal-avatar", version:1, bust:{file,w,h,figure:[x,y,w,h], face?}, full:{…}}` (boxes as 0..1 shares).
Images: WebP with alpha (bust 1024², full 768×1536). URLs: short-lived, same auth.

`error` = `{code: "photo_rejected"|"provider"|"rate_limited"|"invalid_result", retryable, issues?, retryAfterMs?}`.
Issue codes: `low_resolution, no_face, multiple_faces, face_too_small, blurry, too_dark, overexposed, face_cut, not_frontal`.

## Obligations of any backend
- Inference only: the photo is never stored beyond the job, never used for training, never logged.
- The upload is deleted as soon as the sanitised copy exists; the sanitised copy when the job ends (done, failed,
  cancelled). Outputs are deleted on `DELETE` and after 24 h at the latest.
- Quota enforced server-side (reference: 3/day, 10/30 days, cooldown 30 s; a rejected photo does not count).
- Build: only the one the user stated; default neutral. Nothing is inferred from the face.
- An external API Backend needs a DPA with no-training/no-retention terms AND the owner's explicit authorization.
- Pipeline: `personal_avatar.py` — quality check, adaptive chroma key (green / magenta / blue, chosen from the photo
  so hair and accessories never share the key colour), bust then full from the bust, keying with local un-mix and
  luminance-preserving despill, `avatar.json`.
