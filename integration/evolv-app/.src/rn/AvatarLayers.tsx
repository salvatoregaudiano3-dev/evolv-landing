/**
 * AvatarLayers — reference React Native renderer of a `LayerPlan` (port v1).
 *
 * implemented-untested: no device/simulator available. Type-checked against react-native 0.88 / React 19.3 types
 * in a scratch copy of evolv-app (see integration README); never rendered.
 *
 * Suggested destination: `apps/mobile/src/components/avatar/AvatarLayers.tsx`. No new dependency: React Native
 * `Image` + `Animated` only. `expo-image` would add a memory/disk cache and a built-in `transition` crossfade
 * (swap `Image` for it if the app adopts it; not installed in evolv-app today, so not used here).
 *
 * How it draws
 * - the stage is `width` × `height` points; the plan's camera `frame` covers it (or fits, `fit="contain"`), centred;
 * - every layer is an absolutely positioned image at its box (`x, y, w, h`, canvas units) × the stage scale, bottom
 *   to top. Cropped layers (manifest v3) need nothing special: the box already says where the crop sits;
 * - a layer whose image changes (same `id`, new `key`) crossfades: the new image fades in over the old one once it
 *   has loaded (no blank frame), then the old one is unmounted;
 * - optional `breathLift` (canvas px, ≤ 0 = up; engine `sampleIdle(t).breathLift`, ±BREATH_LIFT_PX = 3) lifts the
 *   `upper` rig rigidly, as the landing's raster stage does since V4: no scaling, so the face never stretches.
 *   `breathScale` (legacy, port `pose("breathing", t).breathScale`) still scales about the bottom edge; prefer the lift. Drive it from Reanimated or a timer in the parent; at 60 fps prefer moving this
 *   transform to Reanimated (`useAnimatedStyle`) so it runs on the UI thread;
 * - optional `overlay` (adapter v04 `overlays().blink`, not part of port v1 yet) is shown while `eyelid >= 0.5`.
 */
import { useState } from "react";
import { Animated, Image, Platform, StyleSheet, View } from "react-native";
import type { ImageSourcePropType } from "react-native";

import type { AvatarLayer, LayerPlan } from "@evolv/avatar-engine";

type OkPlan<S> = Extract<LayerPlan<S>, { status: "ok" }>;

export type AvatarLayersProps = {
  plan: OkPlan<ImageSourcePropType>;
  /** stage size in points */
  width: number;
  height: number;
  /** "cover" (default): the frame fills the stage; "contain": the whole frame is visible */
  fit?: "cover" | "contain";
  /** crossfade duration when a layer changes, ms (0 = swap) */
  crossfadeMs?: number;
  /** vertical scale of the `upper` rig (legacy breathing), 1 = rest; prefer `breathLift` */
  breathScale?: number;
  /** rigid vertical lift of the `upper` rig in canvas units (engine sampleIdle().breathLift, ≤ 0 = up), 0 = rest */
  breathLift?: number;
  overlay?: AvatarLayer<ImageSourcePropType>;
  /** eyelid closure 0..1 (port pose().eyelid); the overlay shows from 0.5 */
  eyelid?: number;
  /** `info.capabilities.layerOrder`, to put the overlay at the eyelids' depth (default: on top of the upper rig) */
  layerOrder?: readonly string[];
  accessibilityLabel?: string;
};

/** Stage transform: canvas units → points, with the frame centred in the stage. */
export function stageTransform(plan: Pick<OkPlan<unknown>, "frame">, width: number, height: number, fit: "cover" | "contain" = "cover") {
  const { frame } = plan;
  const scale = fit === "cover" ? Math.max(width / frame.w, height / frame.h) : Math.min(width / frame.w, height / frame.h);
  return { scale, dx: (width - frame.w * scale) / 2 - frame.x * scale, dy: (height - frame.h * scale) / 2 - frame.y * scale };
}

type Box = { left: number; top: number; width: number; height: number };
const boxOf = (l: AvatarLayer<unknown>, t: { scale: number; dx: number; dy: number }): Box => ({ left: t.dx + l.x * t.scale, top: t.dy + l.y * t.scale, width: l.w * t.scale, height: l.h * t.scale });

/** One z-slot of the stack: shows `layer`, crossfading from the previous image when the key changes. */
function FadingLayer({ layer, box, crossfadeMs }: { layer: AvatarLayer<ImageSourcePropType>; box: Box; crossfadeMs: number }) {
  // state adjusted during render when the image changes (React's "storing information from previous renders"
  // pattern): no effect, no ref read during render
  const [state, setState] = useState(() => ({ key: layer.key, source: layer.source, box, previous: null as { source: ImageSourcePropType; box: Box } | null, opacity: new Animated.Value(1) }));
  if (state.key !== layer.key) {
    const fade = crossfadeMs > 0;
    setState({ key: layer.key, source: layer.source, box, previous: fade ? { source: state.source, box: state.box } : null, opacity: new Animated.Value(fade ? 0 : 1) });
  } else if (state.box.left !== box.left || state.box.top !== box.top || state.box.width !== box.width || state.box.height !== box.height) {
    setState({ ...state, box });
  }

  const onLoad = () => {
    if (!state.previous) return;
    const started = state.opacity;
    Animated.timing(started, { toValue: 1, duration: crossfadeMs, useNativeDriver: Platform.OS !== "web" }).start(({ finished }) => {
      if (finished) setState((s) => (s.opacity === started ? { ...s, previous: null } : s));
    });
  };

  return (
    <>
      {state.previous ? <Image alt="" source={state.previous.source} style={[styles.layer, state.previous.box]} accessibilityIgnoresInvertColors /> : null}
      <Animated.Image alt="" source={layer.source} onLoad={onLoad} style={[styles.layer, box, { opacity: state.opacity }]} accessibilityIgnoresInvertColors />
    </>
  );
}

export function AvatarLayers({ plan, width, height, fit = "cover", crossfadeMs = 180, breathScale = 1, breathLift = 0, overlay, eyelid = 0, layerOrder, accessibilityLabel }: AvatarLayersProps) {
  const t = stageTransform(plan, width, height, fit);
  const upper = plan.layers.filter((l) => l.rig === "upper");
  const other = plan.layers.filter((l) => l.rig !== "upper");
  // scale about the bottom edge of the stage: RN scales about the centre, so shift by half the lost height
  // the overlay sits where the eyelids are (engine rasterLayerZ: just above "lidR"), under a fringe or glasses
  const order = layerOrder ?? [];
  const lid = order.indexOf("lidR");
  const cut = lid < 0 ? upper.length : upper.filter((l) => order.indexOf(l.id) <= lid).length;
  const lift = breathLift * t.scale;
  const breath =
    breathScale === 1 && lift === 0 ? undefined : [{ translateY: (height * (1 - breathScale)) / 2 + lift }, { scaleY: breathScale }];

  return (
    <View style={{ width, height, overflow: "hidden" }} accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <View style={[StyleSheet.absoluteFill, breath ? { transform: breath } : null]}>
        {upper.slice(0, cut).map((l) => (
          <FadingLayer key={l.id} layer={l} box={boxOf(l, t)} crossfadeMs={crossfadeMs} />
        ))}
        {overlay && eyelid >= 0.5 ? <Image alt="" source={overlay.source} style={[styles.layer, boxOf(overlay, t)]} accessibilityIgnoresInvertColors /> : null}
        {upper.slice(cut).map((l) => (
          <FadingLayer key={l.id} layer={l} box={boxOf(l, t)} crossfadeMs={crossfadeMs} />
        ))}
      </View>
      {/* layers on other rigs (none in engine v03/v04 art) are drawn without the breathing transform */}
      {other.map((l) => (
        <FadingLayer key={l.id} layer={l} box={boxOf(l, t)} crossfadeMs={crossfadeMs} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ layer: { position: "absolute" } });
