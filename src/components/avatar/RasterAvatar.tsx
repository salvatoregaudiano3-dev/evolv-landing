"use client";

import { memo, useEffect, useRef } from "react";
import { breathing, samplePose, type RasterLayer } from "@/avatar-engine";

type Props = {
  layers: RasterLayer[];
  canvas: { w: number; h: number };
  viewBox: string;
  animate?: boolean;
  className?: string;
  title?: string;
  overflowVisible?: boolean;
};

/**
 * Renders illustrated (raster) layers on their measured canvas. Only breathing is animated: the masters
 * are single flattened images, so head drift and blink need separate head / eyes-closed layers first.
 */
function RasterAvatarInner({ layers, canvas, viewBox, animate = false, className, title, overflowVisible = false }: Props) {
  const upper = useRef<SVGGElement>(null);

  useEffect(() => {
    const g = upper.current;
    if (!animate || !g) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let visible = true;
    let last = 0;
    const t0 = performance.now();
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(g);
    // Pivot at the bottom centre of the canvas: the chest rises, the cut edge stays put.
    const px = canvas.w / 2;
    const py = canvas.h;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden || now - last < 32) return;
      last = now;
      const p = samplePose((now - t0) / 1000, [breathing]);
      g.setAttribute("transform", `translate(${px} ${py}) scale(1 ${(1 + (p.breathScale - 1) * 0.7).toFixed(4)}) translate(${-px} ${-py})`);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      g.removeAttribute("transform");
    };
  }, [animate, canvas.w, canvas.h]);

  return (
    <svg
      viewBox={viewBox}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      preserveAspectRatio="xMidYMid meet"
      style={overflowVisible ? { overflow: "visible" } : undefined}
      data-render="raster"
    >
      <g ref={upper}>
        {layers.map((l) => (
          <image key={`${l.id}:${l.src}`} href={l.src} x={l.x} y={l.y} width={l.w} height={l.h} data-layer={l.id} preserveAspectRatio="none" />
        ))}
      </g>
    </svg>
  );
}

export const RasterAvatar = memo(RasterAvatarInner);
