"use client";

import { useRef, useState } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { Mannequin } from "@/components/avatar/Mannequin";
import { DEFAULT_AVATAR } from "@/lib/avatar";
import { SectionHeader } from "@/components/ui/SectionHeader";

const WORLDS = [
  { id: "dawn", label: "Summit dawn", unlock: "Level 1", sky: ["#5b4636", "#1c1714"], far: "#2b2420", mid: "#1b1715", near: "#0f0d0c", sun: "#f0c08a" },
  { id: "night", label: "Night ridge", unlock: "Level 10", sky: ["#1c2433", "#0b0d12"], far: "#1a1f29", mid: "#12151c", near: "#0a0b0e", sun: "#e8e6f0" },
  { id: "dune", label: "Quiet dunes", unlock: "Level 25", sky: ["#6e5a44", "#241c15"], far: "#3d3127", mid: "#2a211a", near: "#17120e", sun: "#f3d9a8" },
] as const;

/** 12 — Customisable virtual world. Layered SVG landscape with scroll parallax + environment switch. */
export function World() {
  const root = useRef<HTMLElement>(null);
  const [w, setW] = useState<(typeof WORLDS)[number]>(WORLDS[0]);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const st = { trigger: ".world-stage", start: "top bottom", end: "bottom top", scrub: true };
      gsap.to(".w-far", { yPercent: -6, ease: "none", scrollTrigger: st });
      gsap.to(".w-mid", { yPercent: -12, ease: "none", scrollTrigger: st });
      gsap.to(".w-near", { yPercent: -20, ease: "none", scrollTrigger: st });
      gsap.fromTo(".w-avatar", { yPercent: 10 }, { yPercent: -14, ease: "none", scrollTrigger: st });
    },
    { scope: root },
  );
  return (
    <section ref={root} id="world" className="relative py-28 md:py-40" aria-label="Your virtual world">
      <div className="container-x">
        <SectionHeader index="10" eyebrow="Your world" title={["A place that", "grows with you."]} body="Your avatar lives somewhere. Unlock environments, light and objects as you level up — and make the space yours." status="Concept" />
        <div className="world-stage card relative mt-14 aspect-[4/5] overflow-hidden sm:aspect-[16/9] md:mt-20">
          <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" aria-hidden>
            <defs>
              <linearGradient id="w-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={w.sky[0]} style={{ transition: "stop-color 1s" }} />
                <stop offset="1" stopColor={w.sky[1]} style={{ transition: "stop-color 1s" }} />
              </linearGradient>
              <radialGradient id="w-sun">
                <stop offset="0" stopColor={w.sun} stopOpacity=".9" />
                <stop offset="1" stopColor={w.sun} stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="1600" height="900" fill="url(#w-sky)" />
            <circle cx="1080" cy="380" r="260" fill="url(#w-sun)" opacity=".45" />
            <circle cx="1080" cy="380" r="46" fill={w.sun} opacity=".85" style={{ transition: "fill 1s" }} />
            <g className="w-far">
              <path d="M0 640 L180 470 L300 560 L520 330 L700 520 L820 430 L1040 600 L1230 400 L1400 540 L1600 450 L1600 1000 L0 1000Z" fill={w.far} style={{ transition: "fill 1s" }} />
            </g>
            <g className="w-mid">
              <path d="M0 730 L240 560 L420 680 L640 470 L840 640 L1000 560 L1240 720 L1420 600 L1600 690 L1600 1000 L0 1000Z" fill={w.mid} style={{ transition: "fill 1s" }} />
              <path d="M640 470 L700 520 L680 515 L660 540 L640 505 L615 525 L600 512Z" fill="#F3EEE5" opacity=".5" />
            </g>
            <g className="w-near">
              <path d="M0 860 L300 720 L560 800 L800 690 L1060 800 L1300 730 L1600 820 L1600 1000 L0 1000Z" fill={w.near} style={{ transition: "fill 1s" }} />
            </g>
          </svg>
          <div className="w-avatar absolute bottom-[4%] left-1/2 h-[46%] w-[40%] -translate-x-1/2 sm:h-[52%]">
            <Mannequin config={{ ...DEFAULT_AVATAR, outfit: "hoodie", outfitColor: "#2A2B2E" }} view="full" aura={0.2} className="h-full w-full" title="Avatar standing in its world" />
          </div>
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap gap-2 p-4 md:p-6" role="radiogroup" aria-label="Environment">
            {WORLDS.map((x) => (
              <button
                key={x.id}
                role="radio"
                aria-checked={x.id === w.id}
                onClick={() => setW(x)}
                className={`glass rounded-full px-4 py-2 text-[12px] font-medium transition-all active:scale-95 ${x.id === w.id ? "!bg-ivory text-ink" : "text-ivory-dim"}`}
              >
                {x.label} <span className={x.id === w.id ? "text-ink/50" : "text-mute"}>· {x.unlock}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
