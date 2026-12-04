"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { Mannequin } from "@/components/avatar/Mannequin";
import { DEFAULT_AVATAR, type AvatarConfig } from "@/lib/avatar";
import { SectionHeader } from "@/components/ui/SectionHeader";

const STAGES: { day: string; level: number; title: string; body: string; aura: number; cfg: AvatarConfig }[] = [
  { day: "Day 1", level: 1, title: "The decision", body: "You create your avatar as you are today. Honest starting point, no filters.", aura: 0.08, cfg: { ...DEFAULT_AVATAR, build: "lean", outfit: "hoodie", outfitColor: "#2A2B2E" } },
  { day: "Day 30", level: 8, title: "Momentum", body: "Habits start to stick. Your avatar's posture, energy and attributes begin to shift.", aura: 0.28, cfg: { ...DEFAULT_AVATAR, build: "lean" } },
  { day: "Day 90", level: 19, title: "Identity", body: "It's no longer effort — it's who you are. New outfits and places unlock.", aura: 0.55, cfg: { ...DEFAULT_AVATAR, build: "athletic", accessories: ["watch"] } },
  { day: "Day 365", level: 42, title: "Your future self", body: "One year of real choices, visible in one character. You built this.", aura: 0.95, cfg: { ...DEFAULT_AVATAR, build: "strong", outfitColor: "#E9E3D8", accessories: ["watch", "chain"] } },
];

/** 6 — Evolution timeline. Desktop: pinned horizontal scroll. Mobile: vertical cards (native scroll). */
export function Timeline() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px)", () => {
        const track = root.current!.querySelector<HTMLElement>(".tl-track")!;
        const dist = () => track.scrollWidth - window.innerWidth + 80;
        const tween = gsap.to(track, {
          x: () => -dist(),
          ease: "none",
          scrollTrigger: { trigger: ".tl-pin", start: "top top", end: () => `+=${dist()}`, pin: true, scrub: 0.8, invalidateOnRefresh: true },
        });
        gsap.utils.toArray<HTMLElement>(".tl-card").forEach((c) => {
          gsap.from(c.querySelector(".tl-fig"), { scale: 0.85, opacity: 0.3, ease: "none", scrollTrigger: { trigger: c, containerAnimation: tween, start: "left 90%", end: "left 40%", scrub: true } });
        });
        gsap.to(".tl-line", { scaleX: 1, ease: "none", scrollTrigger: { trigger: ".tl-pin", start: "top top", end: () => `+=${dist()}`, scrub: true } });
      });
      mm.add("(max-width: 1023px)", () => {
        gsap.utils.toArray<HTMLElement>(".tl-card").forEach((c) => {
          gsap.from(c, { y: 50, opacity: 0, duration: 1.1, scrollTrigger: { trigger: c, start: "top 85%", once: true } });
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} id="evolution" className="relative" aria-label="Evolution timeline">
      <div className="tl-pin relative overflow-hidden py-28 lg:flex lg:h-screen lg:flex-col lg:justify-center lg:py-0">
        <div className="container-x">
          <SectionHeader index="04" eyebrow="Evolution" title={["Watch yourself", "change."]} body="Your avatar is a mirror with memory. Look back at any day and see how far you've come." />
        </div>
        <div className="relative mt-12 lg:mt-14">
          <div className="absolute left-0 right-0 top-6 hidden h-px bg-ivory/10 lg:block">
            <div className="tl-line h-full origin-left scale-x-0 bg-ivory/60" />
          </div>
          <div className="tl-track container-x flex flex-col gap-5 lg:w-max lg:max-w-none lg:flex-row lg:gap-6 lg:pl-[max(40px,calc((100vw-1240px)/2+40px))]">
            {STAGES.map((s) => (
              <article key={s.day} className="tl-card card relative flex overflow-hidden lg:w-[380px] lg:flex-col">
                <div className="tl-fig relative aspect-[3/4] w-[42%] shrink-0 bg-[radial-gradient(60%_60%_at_50%_45%,rgba(200,162,122,0.14),transparent)] lg:w-full lg:aspect-[4/3.1]">
                  <Mannequin config={s.cfg} view="full" aura={s.aura} className="absolute inset-0 h-full w-full" title={`Avatar at ${s.day}`} />
                </div>
                <div className="flex flex-1 flex-col justify-center gap-2 p-5 lg:p-7">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[13px] font-semibold text-ember">{s.day}</p>
                    <p className="text-[12px] text-mute">Level {s.level}</p>
                  </div>
                  <h3 className="text-xl font-semibold tracking-[-0.03em] md:text-2xl">{s.title}</h3>
                  <p className="text-[14px] leading-relaxed text-ivory-dim">{s.body}</p>
                </div>
              </article>
            ))}
            <div className="hidden w-[20vw] shrink-0 lg:block" />
          </div>
        </div>
        <p className="container-x mt-6 text-[11px] uppercase tracking-[0.16em] text-mute">Illustrative journey · not a guaranteed outcome</p>
      </div>
    </section>
  );
}
