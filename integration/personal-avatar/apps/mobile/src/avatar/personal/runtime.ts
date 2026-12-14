/**
 * The app's single personal-avatar runtime: store, limiter, provider (from the flags), generator. Created lazily so a
 * build with the feature off never touches AsyncStorage for it.
 */
import { personalAvatarConfig } from "./flags";
import { PersonalAvatarGenerator } from "./generator";
import type { AvatarProvider } from "./provider";
import { createDemoProvider, type DemoAvatar } from "./providers/demo";
import { disabledProvider } from "./providers/disabled";
import { createRemoteProvider } from "./providers/remote";
import { DEFAULT_QUOTA, UsageLimiter } from "./quota";
import { asyncStorageKV, deviceAvatarFiles } from "./storage.native";
import { PersonalAvatarStore } from "./store";

/**
 * The six demo avatars, required ONLY in a build made with EXPO_PUBLIC_PERSONAL_AVATAR=1: Metro inlines the env read
 * here and folds the `require` away otherwise, so the default bundle carries no demo image (same pattern as
 * avatar/flags.ts for V6; verify with a web export, INTEGRATION.md §7).
 */
export const DEMO: readonly DemoAvatar[] =
  process.env.EXPO_PUBLIC_PERSONAL_AVATAR === "1" ? (require("./demoAssets") as typeof import("./demoAssets")).DEMO_AVATARS : [];

export type PersonalAvatarRuntime = {
  provider: AvatarProvider;
  store: PersonalAvatarStore;
  limiter: UsageLimiter;
  generator: PersonalAvatarGenerator;
};

let rt: PersonalAvatarRuntime | null = null;

/**
 * `getToken`: the app's session token (Supabase), wired by the integration (see INTEGRATION.md §4). Only the remote
 * provider uses it, and the remote provider is disabled until commercial generation is authorized.
 */
export function personalAvatarRuntime(getToken: () => Promise<string | null> = async () => null): PersonalAvatarRuntime {
  if (rt) return rt;
  const cfg = personalAvatarConfig;
  const provider =
    cfg.provider === "demo"
      ? createDemoProvider(DEMO)
      : cfg.provider === "remote" && cfg.endpoint
        ? createRemoteProvider({ endpoint: cfg.endpoint, name: "evolv", getToken })
        : disabledProvider;
  const store = new PersonalAvatarStore(asyncStorageKV, deviceAvatarFiles);
  const limiter = new UsageLimiter(asyncStorageKV, DEFAULT_QUOTA);
  const generator = new PersonalAvatarGenerator({ provider, store, files: deviceAvatarFiles, limiter });
  void store.load();
  rt = { provider, store, limiter, generator };
  return rt;
}
