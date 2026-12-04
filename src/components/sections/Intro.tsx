"use client";

import { useRef, useState } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { MOUNTAIN_PATH } from "@/components/brand/Logo";
import { markIntroDone } from "@/lib/intro";

const KEY = "evolv-intro-seen";

/** 1 — Animated logo intro (plays once per session, skippable, respects reduced motion). */
export function Intro() {
  const root = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const seen = sessionStorage.getItem(KEY) === "1";
      if (seen || prefersReducedMotion()) {
        setGone(true);
        markIntroDone();
        return;
      }
      document.documentElement.classList.add("intro-lock");
      const path = el.querySelector<SVGPathElement>(".intro-path")!;
      const len = path.getTotalLength();
      const finish = () => {
        sessionStorage.setItem(KEY, "1");
        document.documentElement.classList.remove("intro-lock");
        setGone(true);
      };
      const tl = gsap.timeline({ defaults: { ease: "expo.inOut" } });
      tl.set(path, { strokeDasharray: len, strokeDashoffset: len, fillOpacity: 0 })
        .to(path, { strokeDashoffset: 0, duration: 1.3, ease: "power2.inOut" })
        .to(path, { fillOpacity: 1, duration: 0.5, ease: "power1.out" }, "-=0.25")
        .from(".intro-letter", { yPercent: 120, opacity: 0, stagger: 0.05, duration: 0.8, ease: "expo.out" }, "-=0.35")
        .from(".intro-tag", { opacity: 0, y: 8, duration: 0.6, ease: "power2.out" }, "-=0.4")
        .to(".intro-stack", { scale: 0.92, opacity: 0, duration: 0.7, ease: "power3.in" }, "+=0.35")
        .add(() => markIntroDone(), "-=0.2")
        .to(el, { yPercent: -100, duration: 0.9 }, "-=0.35")
        .add(finish);

      const skip = () => tl.progress(1);
      el.addEventListener("click", skip);
      return () => {
        el.removeEventListener("click", skip);
        document.documentElement.classList.remove("intro-lock");
      };
    },
    { scope: root },
  );

  if (gone) return null;
  return (
    <div ref={root} className="fixed inset-0 z-[100] grid cursor-pointer place-items-center bg-ink" aria-hidden data-testid="intro">
      <div className="intro-stack flex flex-col items-center gap-6">
        <svg viewBox="-6 -6 412 232" className="w-28 text-ivory md:w-36" aria-hidden>
          <path className="intro-path" d={MOUNTAIN_PATH} fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        </svg>
        <div className="flex overflow-hidden text-5xl font-semibold tracking-[-0.05em] md:text-6xl">
          {"evolv.".split("").map((l, i) => (
            <span key={i} className={`intro-letter inline-block ${l === "." ? "text-ember" : ""}`}>
              {l}
            </span>
          ))}
        </div>
        <p className="intro-tag eyebrow">Create yourself. Become more.</p>
      </div>
    </div>
  );
}
