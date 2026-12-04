"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { Mountain } from "@/components/brand/Logo";

const TEXT =
  "You are not a finished product. Every rep, every page, every early morning is a vote for who you become. EVOLV makes those votes visible — so you can see the person you are building, one day at a time.";

/** 13 — Brand philosophy. Words light up as you scroll (scrubbed opacity — cheap on mobile). */
export function Philosophy() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) {
        gsap.set(".ph-word", { opacity: 1 });
        return;
      }
      gsap.fromTo(".ph-word", { opacity: 0.14 }, { opacity: 1, stagger: 0.1, ease: "none", scrollTrigger: { trigger: ".ph-text", start: "top 80%", end: "bottom 45%", scrub: true } });
      gsap.from(".ph-mark", { rotate: -8, scale: 0.7, opacity: 0, duration: 1.4, scrollTrigger: { trigger: root.current, start: "top 75%", once: true } });
    },
    { scope: root },
  );
  return (
    <section ref={root} id="philosophy" className="relative py-32 md:py-48" aria-label="Philosophy">
      <div className="container-x max-w-[1000px]">
        <Mountain className="ph-mark mb-10 w-16 text-ivory" title="" aria-hidden />
        <p className="eyebrow mb-8">11 — Philosophy</p>
        <p className="ph-text text-[clamp(1.75rem,4.6vw,3.6rem)] font-semibold leading-[1.12] tracking-[-0.035em]">
          {TEXT.split(" ").map((w, i) => (
            <span key={i} className="ph-word">
              {w}{" "}
            </span>
          ))}
        </p>
        <p className="mt-14 text-xl font-semibold tracking-[-0.03em] text-ivory-dim md:text-2xl">
          Create yourself. <span className="text-ivory">Become more.</span>
        </p>
      </div>
    </section>
  );
}
