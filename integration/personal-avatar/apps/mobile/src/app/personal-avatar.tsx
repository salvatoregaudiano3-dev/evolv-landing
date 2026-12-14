import { useRouter } from "expo-router";

import { PersonalAvatarFlow } from "@/features/personal-avatar/PersonalAvatarFlow";
import { personalAvatarConfig } from "@/avatar/personal/flags";

/** Route /personal-avatar. Only reachable when EXPO_PUBLIC_PERSONAL_AVATAR=1 (the entry points are hidden otherwise). */
export default function PersonalAvatarScreen() {
  const router = useRouter();
  if (!personalAvatarConfig.enabled) return null;
  return <PersonalAvatarFlow onExit={() => (router.canGoBack() ? router.back() : router.replace("/home" as never))} />;
}
