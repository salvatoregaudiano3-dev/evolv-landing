"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { SectionHeader } from "@/components/ui/SectionHeader";

const SOURCES = [
  { k: "Steps", v: "9,842", to: "Health" },
  { k: "Workouts", v: "45 min", to: "Strength" },
  { k: "Sleep", v: "7 h 50", to: "Recovery" },
  { k: "Mindful minutes", v: "10 min", to: "Mind" },
];

/** 10 — Apple Health (planned). Data chips flow into avatar attributes. */
export function Health() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const tl = gsap.timeline({ scrollTrigger: { trigger: ".health-flow", start: "top 75%", once: true } });
      tl.from(".h-src", { x: -30, opacity: 0, stagger: 0.12, duration: 0.9 })
        .from(".h-line", { scaleX: 0, transformOrigin: "left", stagger: 0.12, duration: 0.8, ease: "power2.inOut" }, "-=0.5")
        .from(".h-dst", { x: 30, opacity: 0, stagger: 0.12, duration: 0.9 }, "-=0.6");
    },
    { scope: root },
  );
  return (
    <section ref={root} id="health" className="relative py-28 md:py-40" aria-label="Apple Health integration (planned)">
      <div className="container-x">
        <SectionHeader
          index="08"
          eyebrow="Apple Health"
          title={["Your body", "already keeps score."]}
          status="Planned integration"
          body="With your permission, EVOLV will read activity, workouts and sleep from Apple Health, so the effort you already make counts automatically. Nothing is shared without your consent."
        />
        <div className="health-flow card mt-14 grid gap-3 p-5 md:mt-20 md:p-10">
          {SOURCES.map((s) => (
            <div key={s.k} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 md:gap-6">
              <div className="h-src flex items-center justify-between rounded-2xl bg-ivory/[0.04] px-4 py-3.5">
                <span className="flex items-center gap-2.5 text-[13px] md:text-[15px]">
                  <svg viewBox="0 0 24 24" className="size-4 text-[#ff5a5f]" aria-hidden>
                    <path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.3 2.4.7-1.2 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" />
                  </svg>
                  {s.k}
                </span>
                <span className="hidden text-[13px] text-ivory-dim sm:inline">{s.v}</span>
              </div>
              <div className="h-line h-px w-6 bg-gradient-to-r from-ivory/10 via-ivory/60 to-ivory/10 md:w-24" />
              <div className="h-dst flex items-center justify-between rounded-2xl border border-ivory/10 px-4 py-3.5">
                <span className="text-[13px] font-semibold md:text-[15px]">{s.to}</span>
                <span className="text-[12px] text-ember">+XP</span>
              </div>
            </div>
          ))}
          <p className="mt-4 text-[11px] leading-relaxed text-mute">
            Not available yet. Apple Health is a trademark of Apple Inc.; EVOLV is not affiliated with or endorsed by Apple. Final data mapping will be documented before release.
          </p>
        </div>
      </div>
    </section>
  );
}
