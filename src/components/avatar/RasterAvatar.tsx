"use client";

import { memo, useEffect, useRef } from "react";
import { BREATH_LIFT_PX, rasterBlinkWindows, rasterLayerZ, type RasterLayer } from "@/avatar-engine";

/**
 * SVG transform of a layer: V5 head-group layers carry an affine (bust px → view px, AVATAR_V5_CONTRACT.md §2) that
 * applies after the image is placed at its box; every other layer has none (attribute omitted).
 */
const matrixOf = (l: RasterLayer): string | undefined => (l.transform ? `matrix(${l.transform.join(" ")})` : undefined);

type Props = {
  layers: RasterLayer[];
  canvas: { w: number; h: number };
  viewBox: string;
  animate?: boolean;
  className?: string;
  title?: string;
  overflowVisible?: boolean;
  /**
   * Eyes-closed overlay for the current look (composeRaster(...).blink, already tiered). Drawn in z-order (under
   * the front hair) and shown only while the blink (animation.ts blinkAt) is at least half closed. Absent: no blink.
   */
  blink?: RasterLayer;
};

/**
 * Breathing on the flattened raster (animation.ts RASTER_IDLE_CLIPS "breathing", sampleIdle `breathLift`): the whole
 * figure rises rigidly by BREATH_LIFT_PX canvas px over a 4.3 s cycle. No scaling: a non-uniform scale of a flat
 * bust would stretch the face (AVATAR_STUDIO_V4.md §1.4).
 */
const BREATH_PERIOD_MS = 4300;
/** How far ahead blink windows are scheduled (one timer per window edge, nothing runs between blinks). */
const BLINK_HORIZON_S = 6;

/**
 * Renders illustrated (raster) layers on their measured canvas. Breathing is animated (rigid lift); blinking only
 * when the look has an eyes-closed overlay (`blink`; none delivered yet, so no blink today). Head drift needs a
 * separate head layer first.
 *
 * Breathing runs as a CSS translate animation on the <svg> box (Web Animations API), so the compositor moves
 * the already-painted layers: no main-thread work and no repaint of 1024 × 1536 images per tick.
 */
function RasterAvatarInner({ layers, canvas, viewBox, animate = false, className, title, overflowVisible = false, blink }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const lids = useRef<SVGImageElement>(null);

  useEffect(() => {
    const el = svg.current;
    if (!animate || !el || typeof el.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // canvas px → CSS px at the current framing (preserveAspectRatio "meet": the smaller ratio wins)
    const [, , vw, vh] = viewBox.split(" ").map(Number);
    const r = el.getBoundingClientRect();
    const lift = +(BREATH_LIFT_PX * Math.min(r.width / vw, r.height / vh)).toFixed(2);
    if (!(lift > 0)) return;
    const anim = el.animate([{ transform: "translateY(0px)" }, { transform: `translateY(${-lift}px)` }, { transform: "translateY(0px)" }], {
      duration: BREATH_PERIOD_MS,
      iterations: Infinity,
      easing: "ease-in-out",
    });
    // pause while scrolled away (no compositor work for an invisible avatar)
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? anim.play() : anim.pause()));
    io.observe(el);
    return () => {
      io.disconnect();
      anim.cancel();
    };
  }, [animate, viewBox]);

  // Blink: timers on the closed windows of the shared blink timing (rasterBlinkWindows), toggling the overlay's
  // opacity attribute. No per-frame work; the overlay stays in the DOM (opacity 0) so it is fetched up front.
  const blinkSrc = blink?.src;
  useEffect(() => {
    const el = lids.current;
    if (!blinkSrc || !animate || !el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: number[] = [];
    let alive = true;
    const plan = () => {
      if (!alive) return;
      const t0 = performance.now() / 1000;
      for (const [a, b] of rasterBlinkWindows(t0, BLINK_HORIZON_S)) {
        timers.push(window.setTimeout(() => el.setAttribute("opacity", "1"), (a - t0) * 1000));
        timers.push(window.setTimeout(() => el.setAttribute("opacity", "0"), (b - t0) * 1000));
      }
      timers.push(window.setTimeout(plan, BLINK_HORIZON_S * 1000));
    };
    plan();
    return () => {
      alive = false;
      timers.forEach((t) => window.clearTimeout(t));
      el.setAttribute("opacity", "0");
    };
  }, [blinkSrc, animate]);

  // the overlay goes above every layer under the eyelids, below front hair and head accessories
  const drawn = blink ? [...layers.filter((l) => rasterLayerZ(l.id) < rasterLayerZ("eyesClosed")), blink, ...layers.filter((l) => rasterLayerZ(l.id) >= rasterLayerZ("eyesClosed"))] : layers;

  return (
    <svg
      ref={svg}
      viewBox={viewBox}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      preserveAspectRatio="xMidYMid meet"
      style={overflowVisible ? { overflow: "visible" } : undefined}
      data-render="raster"
      data-canvas={`${canvas.w}x${canvas.h}`}
    >
      {drawn.map((l) =>
        l === blink ? (
          <image key={`blink:${l.src}`} ref={lids} href={l.src} x={l.x} y={l.y} width={l.w} height={l.h} transform={matrixOf(l)} data-layer={l.id} opacity={0} preserveAspectRatio="none" />
        ) : (
          <image key={`${l.id}:${l.src}`} href={l.src} x={l.x} y={l.y} width={l.w} height={l.h} transform={matrixOf(l)} data-layer={l.id} preserveAspectRatio="none" />
        ),
      )}
    </svg>
  );
}

export const RasterAvatar = memo(RasterAvatarInner);
