"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/gsap";
import type { Character } from "@/lib/avatar3d";
import type { StudioEngine } from "./studioEngine";

export type StageStatus = "waiting" | "loading" | "ready" | "fallback";

type Props = {
  character: Character;
  hairTint: string | null;
  view: "full" | "face";
  yaw: number;
  onYaw: (deg: number) => void;
  onStatus?: (s: StageStatus) => void;
};

/**
 * Real-time 3D stage. three.js is imported only when the stage approaches the viewport
 * (progressive loading). Until a model is on screen — or forever, when WebGL is missing —
 * a static render of the same character is shown and labelled as such.
 */
export function AvatarStage({ character, hairTint, view, yaw, onYaw, onStatus }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<StudioEngine | null>(null);
  const [status, setStatus] = useState<StageStatus>("waiting");
  const [near, setNear] = useState(false);
  const [booted, setBooted] = useState(false);
  const latest = useRef({ onYaw, hairTint, view });
  useEffect(() => {
    latest.current = { onYaw, hairTint, view };
  });

  useEffect(() => onStatus?.(status), [status, onStatus]);

  // 1 — wait until the stage is within ~1 viewport before downloading anything.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // 2 — boot the engine (lazy chunk).
  useEffect(() => {
    if (!near || !host.current) return;
    let cancelled = false;
    let io: IntersectionObserver | null = null;
    (async () => {
      const mod = await import("./studioEngine");
      if (cancelled || !host.current) return;
      if (!mod.webglAvailable()) {
        setStatus("fallback");
        return;
      }
      const e = new mod.StudioEngine(host.current, { reducedMotion: prefersReducedMotion(), onYaw: (d) => latest.current.onYaw(d) });
      engine.current = e;
      e.canvas.addEventListener("webglcontextlost", () => setStatus("fallback"));
      io = new IntersectionObserver(([en]) => e.setVisible(en.isIntersecting));
      io.observe(host.current);
      setStatus("loading");
      setBooted(true);
    })();
    return () => {
      cancelled = true;
      io?.disconnect();
      engine.current?.dispose();
      engine.current = null;
      setBooted(false);
    };
  }, [near]);

  // 3 — character changes.
  useEffect(() => {
    const e = engine.current;
    if (!e || !booted) return;
    let alive = true;
    setStatus("loading");
    e.load(character.src)
      .then(() => {
        if (!alive) return;
        e.setHairTint(latest.current.hairTint);
        e.setView(latest.current.view);
        setStatus("ready");
      })
      .catch(() => alive && setStatus("fallback"));
    return () => {
      alive = false;
    };
  }, [character.src, booted]);

  useEffect(() => engine.current?.setHairTint(hairTint), [hairTint, status]);
  useEffect(() => engine.current?.setView(view), [view]);
  useEffect(() => engine.current?.setYaw(yaw), [yaw]);

  const poster = character.thumb.replace(/\/([^/]+)\.webp$/, "/poster-$1.webp");

  return (
    <div className="absolute inset-0" data-status={status} data-testid="avatar-stage">
      {/* static render underlay: visible while loading and as the no-WebGL fallback */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={poster}
        alt={status === "fallback" ? `Static render of ${character.label}` : ""}
        className={`pointer-events-none absolute inset-0 h-full w-full object-contain transition-opacity duration-700 ${status === "ready" ? "opacity-0" : "opacity-60"}`}
        draggable={false}
      />
      <div ref={host} className={`absolute inset-0 cursor-grab transition-opacity duration-700 active:cursor-grabbing ${status === "ready" ? "opacity-100" : "opacity-0"}`} />
      {status === "loading" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-16 flex justify-center">
          <span className="rounded-full bg-ink/70 px-3 py-1.5 text-[11px] text-ivory-dim backdrop-blur" style={{ animation: "pulse-soft 1.6s ease-in-out infinite" }}>
            Loading 3D character…
          </span>
        </div>
      )}
      {status === "fallback" && (
        <p className="absolute inset-x-4 bottom-16 text-center text-[11px] text-ivory-dim">Static render — real-time 3D needs WebGL, which is unavailable on this device.</p>
      )}
    </div>
  );
}
