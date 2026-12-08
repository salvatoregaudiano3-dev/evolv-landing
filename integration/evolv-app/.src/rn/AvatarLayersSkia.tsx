/**
 * AvatarLayersSkia — the same `LayerPlan` drawn with @shopify/react-native-skia.
 *
 * implemented-untested: no device/simulator available. Type-checked against @shopify/react-native-skia's types in a
 * scratch copy of evolv-app only if the integration README says so; never rendered.
 *
 * Decision: NOT needed today. The illustrated avatar is a static stack of 2–6 opaque-edged WebP images; React
 * Native `Image` views (AvatarLayers.tsx) draw that with no new native dependency, work in Expo Go and on web, and
 * the crossfade runs on the native driver. Skia earns its cost (a native module of several MB per ABI, a dev build
 * if Expo Go's bundled version does not match — not verified) only when one of these lands:
 * - per-rig animation at 60 fps on illustrated layers (head turn, blink overlay timing, breathing) driven by
 *   Reanimated shared values on the UI thread, with one canvas instead of N animated views;
 * - blend / mask / colour work on raster art: tinting a neutral hair or garment layer with the user's colour
 *   (`ColorMatrix`, `BlendColor`), soft masks between layers, shadows — none of which RN `Image` can do;
 * - exporting the avatar as a picture (`makeImageSnapshot`) for sharing or a generated thumbnail;
 * - many more layers (accessories, effects), where one GPU canvas beats a deep view tree.
 * Until then keep AvatarLayers.tsx; this file shows that the plan maps 1:1 onto Skia, so switching is local.
 *
 * Images: `useImage` decodes each source (a Metro `require()` id or a URI) into an SkImage. Decoded memory is
 * `pixelWidth × pixelHeight × 4` per layer (the port gives both): cropped v04 layers keep it small. No crossfade
 * here (it would be an opacity shared value per layer); swaps are immediate once the new image has decoded.
 *
 * Engine V5: a head-group layer's `transform` (`AvatarLayerV5`, affine from bust canvas units to the plan's canvas)
 * wraps it in a Group: translate(e, f) · rotate · skewX · scale, about the canvas origin (Skia's default). Skia's
 * `skewX` takes the skew FACTOR (tangent), not an angle, and `rotate` radians. implemented-untested.
 */
import { useState } from "react";
import { Canvas, Group, Image as SkiaImage, useImage } from "@shopify/react-native-skia";
import type { DataSourceParam, SkImage } from "@shopify/react-native-skia";

import type { AvatarBox, AvatarLayer, AvatarLayerV5, LayerPlan } from "@evolv/avatar-engine";

/** Engine `affineDecompose` (copied: components cannot import `vendor/`): A = R · K(skew) · S. */
function skiaTransform(m: readonly [number, number, number, number, number, number]) {
  const [a, b, c, d, e, f] = m;
  const scaleX = Math.hypot(a, b);
  const scaleY = scaleX === 0 ? 0 : (a * d - b * c) / scaleX;
  const skew = scaleX === 0 || scaleY === 0 ? 0 : (a * c + b * d) / (scaleX * scaleY);
  return [{ translateX: e }, { translateY: f }, { rotate: Math.atan2(b, a) }, { skewX: skew }, { scaleX }, { scaleY }];
}

type OkPlan<S> = Extract<LayerPlan<S>, { status: "ok" }>;

export type AvatarLayersSkiaProps = {
  plan: OkPlan<DataSourceParam>;
  width: number;
  height: number;
  fit?: "cover" | "contain";
  /** vertical scale of the `upper` rig about the bottom of the stage (breathing) */
  breathScale?: number;
};

/** One layer: decoded on demand, drawn at its box in canvas units (the parent group maps canvas → points). */
function Layer({ layer }: { layer: AvatarLayer<DataSourceParam> }) {
  const image = useImage(layer.source);
  // keep drawing this z-slot's previous image (at its own box) until the new one has decoded: never a blank frame
  const [shown, setShown] = useState<{ image: SkImage; box: AvatarBox } | null>(null);
  if (image && shown?.image !== image) setShown({ image, box: { x: layer.x, y: layer.y, w: layer.w, h: layer.h } });
  if (!shown) return null;
  return <SkiaImage image={shown.image} x={shown.box.x} y={shown.box.y} width={shown.box.w} height={shown.box.h} fit="fill" />;
}

export function AvatarLayersSkia({ plan, width, height, fit = "cover", breathScale = 1 }: AvatarLayersSkiaProps) {
  const { frame } = plan;
  const scale = fit === "cover" ? Math.max(width / frame.w, height / frame.h) : Math.min(width / frame.w, height / frame.h);
  const dx = (width - frame.w * scale) / 2 - frame.x * scale;
  const dy = (height - frame.h * scale) / 2 - frame.y * scale;
  // canvas → points, then breathing about the bottom edge of the stage
  const stage = [{ translateY: height * (1 - breathScale) }, { scaleY: breathScale }];
  const toPoints = [{ translateX: dx }, { translateY: dy }, { scale }];
  return (
    <Canvas style={{ width, height }}>
      <Group transform={stage}>
        <Group transform={toPoints}>
          {plan.layers.map((l) => {
            const m = (l as AvatarLayerV5<DataSourceParam>).transform;
            return m ? (
              <Group key={l.id} transform={skiaTransform(m)}>
                <Layer layer={l} />
              </Group>
            ) : (
              <Layer key={l.id} layer={l} />
            );
          })}
        </Group>
      </Group>
    </Canvas>
  );
}
