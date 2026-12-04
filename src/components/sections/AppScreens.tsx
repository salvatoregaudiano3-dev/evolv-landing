"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { PhoneFrame } from "@/components/phone/PhoneFrame";
import { HomeScreen, NutritionScreen, ProgressScreen } from "@/components/phone/Screens";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { ConceptTag } from "@/components/ui/ConceptTag";

/** 7 — Animated iPhone mockups. Desktop: staggered parallax trio. Mobile: swipeable snap carousel. */
export function AppScreens() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".phone", { y: 120, opacity: 0, rotateX: 12, stagger: 0.12, duration: 1.5, scrollTrigger: { trigger: ".phones", start: "top 80%", once: true } });
      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px)", () => {
        gsap.to(".phone-l", { y: 60, ease: "none", scrollTrigger: { trigger: ".phones", start: "top bottom", end: "bottom top", scrub: true } });
        gsap.to(".phone-r", { y: 90, ease: "none", scrollTrigger: { trigger: ".phones", start: "top bottom", end: "bottom top", scrub: true } });
        gsap.to(".phone-c", { y: -40, ease: "none", scrollTrigger: { trigger: ".phones", start: "top bottom", end: "bottom top", scrub: true } });
      });
      gsap.from(".radar-shape", { scale: 0, duration: 1.6, ease: "expo.out", scrollTrigger: { trigger: ".radar-shape", start: "top 90%", once: true } });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} id="app" className="relative overflow-hidden py-28 md:py-40" aria-label="Inside the app">
      <div className="pointer-events-none absolute inset-x-0 top-1/3 -z-10 h-[60%] bg-[radial-gradient(50%_50%_at_50%_50%,rgba(243,238,229,0.06),transparent)]" />
      <div className="container-x">
        <SectionHeader index="05" eyebrow="Inside the app" title={["Calm data.", "Clear direction."]} align="center" body="Dashboards that feel like a premium instrument: rings, trends and one obvious next step. Nothing noisy." />
        <div className="mt-6 flex justify-center">
          <ConceptTag>Interface preview · sample data · design in progress</ConceptTag>
        </div>
      </div>
      <div className="phones no-scrollbar mt-14 flex snap-x snap-mandatory gap-5 overflow-x-auto px-[calc(50vw-130px)] pb-10 [perspective:1200px] md:mt-20 lg:justify-center lg:overflow-visible lg:px-0">
        <div className="phone phone-l snap-center lg:mt-16">
          <PhoneFrame label="Progress screen preview">
            <ProgressScreen />
          </PhoneFrame>
          <p className="mt-4 text-center text-[12px] text-mute">Progress</p>
        </div>
        <div className="phone phone-c snap-center">
          <PhoneFrame label="Home screen preview" className="lg:w-[290px]">
            <HomeScreen />
          </PhoneFrame>
          <p className="mt-4 text-center text-[12px] text-mute">Today</p>
        </div>
        <div className="phone phone-r snap-center lg:mt-16">
          <PhoneFrame label="Nutrition screen preview">
            <NutritionScreen />
          </PhoneFrame>
          <p className="mt-4 text-center text-[12px] text-mute">Nutrition</p>
        </div>
      </div>
    </section>
  );
}
