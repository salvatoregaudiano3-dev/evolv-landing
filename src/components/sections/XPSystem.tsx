"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { ACTIVITIES } from "@/lib/content";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { ConceptTag } from "@/components/ui/ConceptTag";

const START_XP = 620; // into level 12, need 1,000 → sample
const NEED = 1000;
const STATS = ["Strength", "Mind", "Health", "Discipline", "Recovery"] as const;

/** 5 — Real activities become XP. Sticky HUD + scroll-scrubbed list (no pinning → natural iOS scroll). */
export function XPSystem() {
  const root = useRef<HTMLElement>(null);
  const total = ACTIVITIES.reduce((s, a) => s + a.xp, 0);

  useGSAP(
    () => {
      const items = gsap.utils.toArray<HTMLElement>(".xp-item");
      const counter = root.current!.querySelector<HTMLElement>(".xp-counter")!;
      const lvl = root.current!.querySelector<HTMLElement>(".xp-level")!;
      const bar = root.current!.querySelector<HTMLElement>(".xp-bar")!;
      const state = { xp: 0 };
      const render = () => {
        const cur = START_XP + state.xp;
        const leveled = cur >= NEED;
        const into = leveled ? cur - NEED : cur;
        counter.textContent = `+${Math.round(state.xp)}`;
        lvl.textContent = leveled ? "13" : "12";
        bar.style.transform = `scaleX(${Math.min(1, into / (leveled ? 1100 : NEED))})`;
        root.current!.dataset.levelup = leveled ? "1" : "0";
      };
      render();
      if (prefersReducedMotion()) {
        state.xp = total;
        render();
        items.forEach((i) => i.classList.add("is-done"));
        return;
      }
      items.forEach((item, i) => {
        const before = ACTIVITIES.slice(0, i).reduce((s, a) => s + a.xp, 0);
        gsap.timeline({
          scrollTrigger: {
            trigger: item,
            start: "top 62%",
            end: "top 40%",
            scrub: 0.4,
            onToggle: (s) => item.classList.toggle("is-done", s.isActive || s.progress === 1),
            onLeave: () => item.classList.add("is-done"),
            onLeaveBack: () => item.classList.remove("is-done"),
          },
        }).fromTo(state, { xp: before }, { xp: before + ACTIVITIES[i].xp, ease: "none", onUpdate: render });
      });
    },
    { scope: root },
  );

  return (
    <section ref={root} id="progress" data-levelup="0" className="group/xp relative py-28 md:py-40" aria-label="Activities become XP">
      <div className="container-x">
        <SectionHeader
          index="03"
          eyebrow="Progression"
          title={["Real life", "is the game."]}
          body="No grinding in a virtual world. The XP comes from what you actually do — and every attribute of your avatar reflects a part of your life."
        />
        <div className="mt-14 grid gap-10 md:mt-20 md:grid-cols-[1fr_1.1fr] md:gap-16">
          {/* sticky HUD */}
          <div className="md:order-2">
            <div className="card sticky top-20 z-10 p-5 md:top-28 md:p-8">
              <div className="flex items-start justify-between">
                <div>
                  <p className="eyebrow">Today</p>
                  <p className="mt-2 text-5xl font-semibold tracking-[-0.05em] md:text-7xl">
                    <span className="xp-counter tabular-nums">+0</span> <span className="text-2xl text-ivory-dim md:text-3xl">XP</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="eyebrow">Level</p>
                  <p className="xp-level mt-2 text-4xl font-semibold tracking-[-0.04em] transition-colors duration-500 group-data-[levelup=1]/xp:text-ember md:text-5xl">12</p>
                </div>
              </div>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-ivory/10">
                <div className="xp-bar h-full origin-left rounded-full bg-gradient-to-r from-ivory-dim to-ivory" style={{ transform: "scaleX(.62)" }} />
              </div>
              <p className="mt-3 h-5 text-[13px] text-ivory-dim">
                <span className="group-data-[levelup=1]/xp:hidden">Keep going — level 13 is close.</span>
                <span className="hidden font-medium text-ember group-data-[levelup=1]/xp:inline">Level up. Your avatar evolved.</span>
              </p>
              <div className="mt-6 hidden grid-cols-5 gap-2 md:grid">
                {STATS.map((s) => (
                  <div key={s} className="rounded-xl bg-ivory/[0.03] p-2 text-center">
                    <p className="text-[10px] text-mute">{s}</p>
                  </div>
                ))}
              </div>
              <div className="mt-5">
                <ConceptTag>Example XP values · balancing in progress</ConceptTag>
              </div>
            </div>
          </div>

          {/* activities */}
          <ol className="flex flex-col gap-3 md:order-1 md:gap-4 md:py-[12vh]">
            {ACTIVITIES.map((a) => (
              <li
                key={a.id}
                className="xp-item group card flex items-center gap-4 p-4 transition-all duration-500 md:p-5 [&.is-done]:border-ivory/25 [&.is-done]:bg-ivory/[0.05]"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-ivory/20 transition-all duration-500 group-[.is-done]:border-ivory group-[.is-done]:bg-ivory">
                  <svg viewBox="0 0 24 24" className="size-4 text-ink opacity-0 transition-opacity duration-300 group-[.is-done]:opacity-100" aria-hidden>
                    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold md:text-base">{a.label}</p>
                  <p className="text-[13px] text-ivory-dim">{a.meta}</p>
                </div>
                <div className="text-right">
                  <p className="text-[15px] font-semibold tabular-nums transition-colors duration-500 group-[.is-done]:text-ember">+{a.xp} XP</p>
                  <p className="text-[11px] text-mute">{a.stat}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
