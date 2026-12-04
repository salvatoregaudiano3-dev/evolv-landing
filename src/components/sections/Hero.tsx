"use client";

import Image from "next/image";
import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { onIntroDone } from "@/lib/intro";
import { HERO_AVATAR } from "@/lib/content";

/** 2 — Cinematic hero: avatar reveal, masked type, scroll zoom + parallax. */
export function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const tl = gsap.timeline({ paused: true });
      tl.fromTo(".hero-avatar", { scale: 1.18, opacity: 0, yPercent: 6 }, { scale: 1, opacity: 1, yPercent: 0, duration: 2.2, ease: "expo.out" })
        .from(".hero-bgword", { opacity: 0, letterSpacing: "0.1em", duration: 2.2, ease: "expo.out" }, 0)
        .from(".hero-line > span", { yPercent: 115, duration: 1.3, stagger: 0.1, ease: "expo.out" }, 0.35)
        .from(".hero-fade", { opacity: 0, y: 18, stagger: 0.08, duration: 1 }, 0.8)
        .from(".hero-hud", { opacity: 0, x: 20, stagger: 0.12, duration: 1 }, 1.1);
      const off = onIntroDone(() => tl.play());

      // Scroll: zoom into the character, push the type away (scrubbed, transform-only).
      gsap
        .timeline({ scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: 0.6 } })
        .to(".hero-avatar-wrap", { scale: 1.22, yPercent: 8, ease: "none" }, 0)
        .to(".hero-copy", { yPercent: -40, opacity: 0, ease: "none" }, 0)
        .to(".hero-bgword", { yPercent: 30, ease: "none" }, 0)
        .to(".hero-hud", { y: -80, opacity: 0, ease: "none" }, 0);
      return off;
    },
    { scope: root },
  );

  return (
    <section ref={root} id="top" className="grain relative isolate h-[100svh] min-h-[640px] overflow-hidden" aria-label="Introduction">
      {/* light */}
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_55%_38%,rgba(200,162,122,0.20),transparent_70%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[55%] bg-gradient-to-t from-ink via-ink/85 to-transparent md:h-1/2 md:via-ink/40" />

      {/* giant wordmark behind the character */}
      <div aria-hidden className="hero-bgword pointer-events-none absolute inset-x-0 top-[16%] -z-10 select-none text-center text-[34vw] font-semibold leading-none tracking-[-0.07em] text-ivory/[0.035] md:top-[8%] md:text-[26vw]">
        evolv
      </div>

      {/* avatar — the mask wraps the image box itself so its edges dissolve into the background */}
      <div className="hero-avatar-wrap absolute inset-x-0 top-[9%] flex h-[56%] origin-bottom justify-center [@media(max-height:700px)]:h-[46%] md:inset-x-auto md:bottom-0 md:right-[3%] md:top-auto md:h-[92%] lg:right-[8%]">
        <div className="hero-avatar relative aspect-[640/885] h-full [mask-image:radial-gradient(50%_56%_at_50%_42%,black_58%,transparent_100%)]">
          <Image src={HERO_AVATAR.src} alt={HERO_AVATAR.alt} fill priority sizes="(max-width: 768px) 70vw, 640px" className="object-cover" />
        </div>
      </div>

      {/* copy */}
      <div className="hero-copy container-x relative z-[2] flex h-full flex-col justify-end pb-[max(28px,env(safe-area-inset-bottom))] md:pb-16">
        <p className="hero-fade eyebrow mb-4">A gamified personal growth app · In development</p>
        <h1 className="display text-[clamp(2.6rem,10.4vw,8.6rem)]">
          <span className="hero-line split-line">
            <span>Create yourself.</span>
          </span>
          <span className="hero-line split-line text-ivory-dim">
            <span>Become more.</span>
          </span>
        </h1>
        <div className="mt-6 flex flex-col gap-5 md:mt-8 md:flex-row md:items-end md:justify-between">
          <p className="hero-fade max-w-md text-[16px] leading-relaxed text-ivory-dim md:text-[17px]">
            Build a 3D avatar of yourself. Every real action — a run, a book, a better night of sleep — makes it evolve.
          </p>
          <div className="hero-fade flex items-center gap-3">
            <a href="#waitlist" className="inline-flex h-12 items-center rounded-full bg-ivory px-7 text-sm font-semibold text-ink transition-transform active:scale-95">
              Join the waitlist
            </a>
            <a href="#avatar" className="inline-flex h-12 items-center rounded-full border border-ivory/15 px-6 text-sm font-medium text-ivory transition-colors hover:bg-ivory/5">
              Explore
            </a>
          </div>
        </div>
      </div>

      {/* HUD (sample data) */}
      <div className="pointer-events-none absolute bottom-[30%] right-5 hidden flex-col gap-3 md:right-8 lg:flex">
        <div className="hero-hud glass w-56 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] text-ivory-dim">
            <span>Level 12</span>
            <span>750 / 1,000 XP</span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ivory/10">
            <div className="h-full w-3/4 rounded-full bg-ivory" />
          </div>
        </div>
        <div className="hero-hud glass flex w-56 items-center justify-between rounded-2xl p-4 text-[12px]">
          <span className="text-ivory-dim">Streak</span>
          <span className="font-semibold">12 days</span>
        </div>
        <p className="hero-hud pr-1 text-right text-[10px] uppercase tracking-[0.18em] text-mute">Sample data</p>
      </div>
    </section>
  );
}
