/**
 * Flags of the personal avatar. Pure: the env is passed in (tests), `personalAvatarConfig` reads Metro's inlined
 * `process.env.EXPO_PUBLIC_*` once.
 *
 * - EXPO_PUBLIC_PERSONAL_AVATAR=1           shows the personal avatar flow (default OFF: the app is unchanged)
 * - EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER     "demo" (default) | "remote"
 * - EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT     base URL of the backend (remote only)
 * - EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED=1  the owner authorized COMMERCIAL AI generation. Without it "remote" is
 *   refused and the provider is "disabled". Today it must stay unset.
 *
 * This client flag is a second lock only: the backend must also refuse generation until it is authorized server-side.
 */
export type PersonalAvatarEnv = Partial<Record<"EXPO_PUBLIC_PERSONAL_AVATAR" | "EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER" | "EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT" | "EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED", string | undefined>>;

export type PersonalAvatarConfig = {
  enabled: boolean;
  provider: "demo" | "remote" | "disabled";
  endpoint?: string;
  /** Why the provider is what it is (shown in diagnostics only). */
  reason: string;
};

export function resolvePersonalAvatarConfig(env: PersonalAvatarEnv): PersonalAvatarConfig {
  const enabled = env.EXPO_PUBLIC_PERSONAL_AVATAR === "1";
  if (!enabled) return { enabled, provider: "disabled", reason: "feature off" };
  const want = env.EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER ?? "demo";
  if (want === "demo" || want === "") return { enabled, provider: "demo", reason: "demo mode" };
  if (want !== "remote") return { enabled, provider: "disabled", reason: `unknown provider "${want}"` };
  if (env.EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED !== "1") return { enabled, provider: "disabled", reason: "commercial AI generation not authorized" };
  const endpoint = env.EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT;
  if (!endpoint || !/^https:\/\//.test(endpoint)) return { enabled, provider: "disabled", reason: "remote provider needs an https endpoint" };
  return { enabled, provider: "remote", endpoint, reason: "remote, authorized" };
}

/** Reads the build's env. Each `process.env.EXPO_PUBLIC_*` must be written out in full for Metro to inline it. */
export const personalAvatarConfig: PersonalAvatarConfig = resolvePersonalAvatarConfig({
  EXPO_PUBLIC_PERSONAL_AVATAR: process.env.EXPO_PUBLIC_PERSONAL_AVATAR,
  EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER: process.env.EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER,
  EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT: process.env.EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT,
  EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED: process.env.EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED,
});
