import { useSyncExternalStore } from "react";

import { personalAvatarConfig } from "./flags";
import type { GeneratorSnapshot } from "./generator";
import { personalAvatarRuntime } from "./runtime";
import type { PersonalAvatar } from "./types";

const none = () => () => undefined;

/** The device's personal avatar, or null (feature off, not loaded yet, or none). Re-renders on change. */
export function usePersonalAvatar(): PersonalAvatar | null {
  const on = personalAvatarConfig.enabled;
  const store = on ? personalAvatarRuntime().store : null;
  return useSyncExternalStore(store ? (fn) => store.subscribe(fn) : none, () => (store ? store.get() : null));
}

/** Snapshot of the running/last generation (phase, progress, error). */
export function useGeneration(): GeneratorSnapshot {
  const on = personalAvatarConfig.enabled;
  const gen = on ? personalAvatarRuntime().generator : null;
  return useSyncExternalStore(gen ? (fn) => gen.subscribe(fn) : none, () => (gen ? gen.snapshot() : IDLE));
}

const IDLE: GeneratorSnapshot = { phase: "idle" };
