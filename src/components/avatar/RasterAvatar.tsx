"use client";

import { memo, useEffect, useRef } from "react";
import { type RasterLayer } from "@/avatar-engine";

type Props = {
  layers: RasterLayer[];
  canvas: { w: number; h: number };
  viewBox: string;
  animate?: boolean;
  className?: string;
  title?: string;
  overflowVisible?: boolean;
};

/** Breathing as in the vector rig (animation.ts `breathing`): 4.3 s cycle, chest +0.6 % × 0.7. */
const BREATH_PERIOD_MS = 4300;
const BREATH_SCALE = 1 + 0.006 * 0.7;

/**
 * Renders illustrated (raster) layers on their measured canvas. Only breathing is animated: the masters
 * are single flattened images, so head drift and blink need separate head / eyes-closed layers first.
 *
 * Breathing runs as a CSS transform animation on the <svg> box (Web Animations API), so the compositor
 * scales the already-painted layers: no main-thread work and no repaint of 1024 × 1536 images per tick
 * (the previous version set an SVG transform attribute 30 times a second, repainting every layer).
 */
function RasterAvatarInner({ layers, canvas, viewBox, animate = false, className, title, overflowVisible = false }: Props) {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = svg.current;
    if (!animate || !el || typeof el.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.style.transformOrigin = "50% 100%";
    const anim = el.animate([{ transform: "scaleY(1)" }, { transform: `scaleY(${BREATH_SCALE})` }, { transform: "scaleY(1)" }], {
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
  }, [animate]);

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
      {layers.map((l) => (
        <image key={`${l.id}:${l.src}`} href={l.src} x={l.x} y={l.y} width={l.w} height={l.h} data-layer={l.id} preserveAspectRatio="none" />
      ))}
    </svg>
  );
}

export const RasterAvatar = memo(RasterAvatarInner);
