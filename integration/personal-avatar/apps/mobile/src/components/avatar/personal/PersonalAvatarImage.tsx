/**
 * The personal avatar engine's renderer: ONE image per view (no layers, no builds, no head placement, so no seam and
 * no halo from compositing). The 2.5D idle (breathing + parallax tilt) is the approved `AvatarIdle` wrapper, and
 * `AvatarStage` keeps its own breathing: both wrap this component exactly as they wrap `AvatarView`.
 */
import { Image, View } from "react-native";

import { placePersonal } from "@/avatar/personal/framing";
import type { PersonalAvatar, PersonalAvatarView } from "@/avatar/personal/types";
import { AvatarIdle } from "@/motion/premium/AvatarIdle";

export type PersonalAvatarImageProps = {
  avatar: PersonalAvatar;
  view: PersonalAvatarView;
  width: number;
  height: number;
  round?: boolean;
  testID?: string;
};

export function PersonalAvatarImage({ avatar, view, width, height, round = false, testID }: PersonalAvatarImageProps) {
  const p = placePersonal(avatar, view, width, height);
  const source = typeof p.image.uri === "number" ? p.image.uri : { uri: p.image.uri };
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={view === "full" ? "Il tuo avatar, figura intera" : "Il tuo avatar"}
      testID={testID ?? "personal-avatar"}
      style={{ width, height, overflow: "hidden", borderRadius: round ? width / 2 : 0 }}
    >
      <Image source={source} resizeMode="stretch" style={{ position: "absolute", left: p.left, top: p.top, width: p.width, height: p.height }} />
    </View>
  );
}

/** With the approved 2.5D idle (breathing + tilt; still with "Reduce motion"). For the avatar screen and onboarding. */
export function PersonalAvatarIdle(props: PersonalAvatarImageProps) {
  return (
    <AvatarIdle width={props.width} height={props.height} testID="personal-avatar-idle">
      <PersonalAvatarImage {...props} />
    </AvatarIdle>
  );
}
