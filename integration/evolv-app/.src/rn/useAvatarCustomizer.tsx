/**
 * useAvatarCustomizer — React binding of `state.ts` (implemented-untested: no device/simulator available;
 * type-checked in a scratch copy of evolv-app only, see integration README).
 *
 * Suggested destination: `apps/mobile/src/avatar/useAvatarCustomizer.ts` (no JSX inside; `.tsx` here only so the
 * landing's lint treats it as React code).
 *
 * API
 *   const { snapshot, customizer, loading, report } = useAvatarCustomizer(customizer);
 *   snapshot.config / .gender / .dirty / .canUndo / .readOnly / .warnings / .looks
 *   customizer.set(slot, value) · apply(patch) · toggleAccessory(id) · switchGender(g) · undo() · reset()
 *   customizer.save() → { ok } | { ok: false, reason } · restore() (discard unsaved changes)
 *
 * - one customizer per screen or per app (create it outside render: `useMemo` / module scope), e.g.
 *     createAvatarCustomizer({ engine: avatarEngine, storage: AsyncStorage })
 *   `avatarEngine` (the app's AvatarEnginePort) satisfies `CustomizerEngine` structurally;
 * - the snapshot is read with `useSyncExternalStore`: `snapshot()` returns the same object until the next change;
 * - `load()` runs once on mount; call `await avatarEngine.ready(snapshot.gender)` before resolving layers (the
 *   engine may load its manifest per gender);
 * - leaving the screen with `snapshot.dirty`: ask, then `save()` or `restore()`.
 */
import { useEffect, useState, useSyncExternalStore } from "react";

import type { AvatarCustomizer, AvatarLike, CustomizerSnapshot, LoadReport } from "./customizer-state";

export type UseAvatarCustomizer<C extends AvatarLike> = {
  snapshot: CustomizerSnapshot<C>;
  customizer: AvatarCustomizer<C>;
  /** true until the first `load()` settles */
  loading: boolean;
  /** what the first load found (status + warnings) */
  report: LoadReport | null;
};

export function useAvatarCustomizer<C extends AvatarLike>(customizer: AvatarCustomizer<C>, options: { autoLoad?: boolean } = {}): UseAvatarCustomizer<C> {
  const autoLoad = options.autoLoad ?? true;
  const snapshot = useSyncExternalStore(customizer.subscribe, customizer.snapshot, customizer.snapshot);
  const [report, setReport] = useState<LoadReport | null>(null);

  useEffect(() => {
    if (!autoLoad) return;
    let live = true;
    void customizer.load().then((r) => {
      if (live) setReport(r);
    });
    return () => {
      live = false;
    };
  }, [customizer, autoLoad]);

  return { snapshot, customizer, loading: autoLoad && report === null, report };
}
