"use client";

import { memo, useEffect, useId, useMemo, useRef } from "react";
import { CLIPS, REST, clipRuns, compose, rigTransforms, samplePose, type AvatarConfig, type Model, type Paint, type Rig } from "@/avatar-engine";

type Props = {
  config: AvatarConfig;
  viewBox: string;
  animate?: boolean;
  className?: string;
  title?: string;
  svgRef?: React.Ref<SVGSVGElement>;
  /** "low" drops procedural strand detail (thumbnails) */
  lod?: "high" | "low";
  /** draw outside the viewBox (needed while a CSS camera transform zooms out past the frame) */
  overflowVisible?: boolean;
};

function useDefs(model: Model, uid: string) {
  return useMemo(() => {
    const grads = new Map<string, { id: string; g: Exclude<Paint, string> }>();
    const paint = (p: Paint | undefined): string | undefined => {
      if (!p || typeof p === "string") return p;
      const key = JSON.stringify(p);
      let e = grads.get(key);
      if (!e) {
        e = { id: `${uid}g${grads.size}`, g: p };
        grads.set(key, e);
      }
      return `url(#${e.id})`;
    };
    const layers = model.layers.map((l) => ({
      ...l,
      shapes: l.shapes.map((s) => ({ ...s, fillRef: paint(s.fill), strokeRef: paint(s.stroke) })),
    }));
    return { layers, grads: [...grads.values()] };
  }, [model, uid]);
}

const Grad = ({ id, g }: { id: string; g: Exclude<Paint, string> }) =>
  g.t === "lin" ? (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
      {g.stops.map(([o, c, a], i) => (
        <stop key={i} offset={o} stopColor={c} stopOpacity={a} />
      ))}
    </linearGradient>
  ) : (
    <radialGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      cx={g.cx}
      cy={g.cy}
      r={g.r}
      gradientTransform={g.sy && g.sy !== 1 ? `translate(0 ${g.cy}) scale(1 ${g.sy}) translate(0 ${-g.cy})` : undefined}
    >
      {g.stops.map(([o, c, a], i) => (
        <stop key={i} offset={o} stopColor={c} stopOpacity={a} />
      ))}
    </radialGradient>
  );

/** SVG renderer for the EVOLV avatar engine. Animation writes transforms directly (no React re-render per frame). */
function AvatarSvgInner({ config, viewBox, animate = false, className, title, svgRef, lod = "high", overflowVisible = false }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  // Keyed by value, not identity: parents can pass fresh objects without forcing a re-compose.
  const key = JSON.stringify(config);
  const model = useMemo(() => compose(JSON.parse(key) as AvatarConfig, { lod }), [key, lod]);
  const { layers, grads } = useDefs(model, uid);
  const rest = useMemo(() => rigTransforms(model, REST), [model]);
  const root = useRef<SVGGElement>(null);

  useEffect(() => {
    if (!animate || !root.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const groups = [...root.current.querySelectorAll<SVGGElement>("[data-rig]")];
    const channels = CLIPS.find((c) => c.id === "idle")!.channels!;
    let raf = 0;
    let visible = true;
    const t0 = performance.now();
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(root.current);
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) return;
      // Idle motion is slow (breath ~4 s, blink ~160 ms): 30 Hz is visually identical and halves paint work.
      if (now - last < 32) return;
      last = now;
      const tr = rigTransforms(model, samplePose((now - t0) / 1000, channels));
      for (const g of groups) g.setAttribute("transform", tr[g.dataset.rig as Rig]);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [animate, model]);

  return (
    <svg ref={svgRef} viewBox={viewBox} className={className} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} preserveAspectRatio="xMidYMid meet" style={overflowVisible ? { overflow: "visible" } : undefined}>
      <defs>
        {Object.entries(model.clips).map(([id, d]) => (
          <clipPath key={id} id={`${uid}${id}`} clipPathUnits="userSpaceOnUse">
            <path d={d} />
          </clipPath>
        ))}
        {grads.map((g) => (
          <Grad key={g.id} id={g.id} g={g.g} />
        ))}
      </defs>
      <g ref={root} strokeLinecap="round" strokeLinejoin="round">
        {layers.map((l) =>
          l.shapes.length ? (
            <g key={l.id} data-layer={l.id} data-rig={l.rig} transform={rest[l.rig] || undefined}>
              {clipRuns(l.shapes, model.clips).map((run, r) => {
                const paths = run.shapes.map((s, i) => <path key={i} d={s.d} fill={s.fillRef ?? "none"} stroke={s.strokeRef} strokeWidth={s.sw} opacity={s.op} />);
                return run.clip ? (
                  <g key={r} clipPath={`url(#${uid}${run.clip})`}>
                    {paths}
                  </g>
                ) : (
                  paths
                );
              })}
            </g>
          ) : null,
        )}
      </g>
    </svg>
  );
}

export const AvatarSvg = memo(AvatarSvgInner, (a, b) => {
  for (const k of Object.keys(a) as (keyof Props)[]) if (k !== "config" && a[k] !== b[k]) return false;
  return JSON.stringify(a.config) === JSON.stringify(b.config);
});
