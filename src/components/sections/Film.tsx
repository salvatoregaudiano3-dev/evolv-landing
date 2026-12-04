"use client";

import { useRef, useState } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { FILM_POSTER, FILM_SRC, DEFAULT_SCENE_AVATAR } from "@/lib/film";
import { Mannequin } from "@/components/avatar/Mannequin";
import { Mountain } from "@/components/brand/Logo";
import { SectionHeader } from "@/components/ui/SectionHeader";

/**
 * 4 — Product presentation.
 * Until the official film exists this plays a code-driven concept reel (clearly labelled).
 * Setting FILM_SRC switches to a native <video> with no other code change.
 */
export function Film() {
  const root = useRef<HTMLElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);
  const [playing, setPlaying] = useState(true);

  useGSAP(
    () => {
      // frame grows from a card into a near-fullscreen "screen" while scrolling in
      if (!prefersReducedMotion()) {
        gsap.fromTo(".film-frame", { scale: 0.86, borderRadius: 40 }, { scale: 1, borderRadius: 28, ease: "none", scrollTrigger: { trigger: ".film-frame", start: "top bottom", end: "center center", scrub: 0.6 } });
      }
      if (FILM_SRC) return;
      const t = gsap.timeline({ repeat: -1, paused: true, defaults: { ease: "expo.inOut", duration: 1.2 } });
      const scenes = gsap.utils.toArray<HTMLElement>(".scene");
      gsap.set(scenes, { autoAlpha: 0 });
      scenes.forEach((s) => {
        t.to(s, { autoAlpha: 1, duration: 0.8 })
          .from(s.querySelectorAll(".sc-in"), { y: 30, opacity: 0, stagger: 0.12, duration: 1 }, "<")
          .fromTo(s.querySelector(".sc-zoom"), { scale: 1.08 }, { scale: 1, duration: 3.4, ease: "none" }, "<")
          .to(s, { autoAlpha: 0, duration: 0.6 }, "+=1.6");
      });
      t.to(".film-progress", { scaleX: 1, duration: t.duration(), ease: "none" }, 0);
      tl.current = t;
      // only run while visible (battery friendly on iPhone)
      gsap.timeline({
        scrollTrigger: {
          trigger: ".film-frame",
          start: "top 85%",
          end: "bottom 15%",
          onToggle: (self) => (self.isActive && !prefersReducedMotion() ? t.play() : t.pause()),
        },
      });
    },
    { scope: root },
  );

  const toggle = () => {
    if (!tl.current) return;
    if (tl.current.paused()) tl.current.play();
    else tl.current.pause();
    setPlaying(!tl.current.paused());
  };

  return (
    <section ref={root} id="film" className="relative py-28 md:py-40" aria-label="Product film">
      <div className="container-x">
        <SectionHeader index="02" eyebrow="The film" title={["See EVOLV", "in motion."]} status="Concept" body="A first look at the idea in 20 seconds. The official product film is in production." />
        <div className="film-frame card relative mt-12 aspect-[4/5] overflow-hidden will-change-transform sm:aspect-video md:mt-16">
          {FILM_SRC ? (
            <video className="h-full w-full object-cover" src={FILM_SRC} poster={FILM_POSTER ?? undefined} controls playsInline preload="metadata" />
          ) : (
            <>
              <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_40%,#2a241f,#0b0b0c_70%)]" />
              {/* Scene 1 */}
              <div className="scene absolute inset-0 grid place-items-center">
                <div className="sc-zoom flex flex-col items-center gap-5 text-center">
                  <Mountain className="sc-in w-20 text-ivory" title="" />
                  <p className="sc-in display text-4xl md:text-6xl">Who do you want to become?</p>
                </div>
              </div>
              {/* Scene 2 */}
              <div className="scene absolute inset-0 grid grid-cols-1 items-center gap-4 p-6 sm:grid-cols-2 md:p-14">
                <div className="sc-zoom mx-auto h-[55%] w-full sm:h-[90%]">
                  <Mannequin config={DEFAULT_SCENE_AVATAR} view="full" aura={0.5} className="h-full w-full" title="" />
                </div>
                <div className="flex flex-col gap-3">
                  <p className="sc-in eyebrow">Step 1</p>
                  <p className="sc-in display text-3xl md:text-5xl">Create your avatar.</p>
                  <p className="sc-in text-ivory-dim">A version of you — down to the details.</p>
                </div>
              </div>
              {/* Scene 3 */}
              <div className="scene absolute inset-0 grid place-items-center p-6">
                <div className="sc-zoom flex w-full max-w-md flex-col gap-3">
                  <p className="sc-in eyebrow text-center">Step 2</p>
                  <p className="sc-in display mb-4 text-center text-3xl md:text-5xl">Live. Earn XP.</p>
                  {[
                    ["Morning run", "+120 XP"],
                    ["30 pages read", "+60 XP"],
                    ["8 h of sleep", "+50 XP"],
                  ].map(([a, x]) => (
                    <div key={a} className="sc-in glass flex items-center justify-between rounded-2xl px-5 py-4 text-sm">
                      <span>{a}</span>
                      <span className="font-semibold text-ember">{x}</span>
                    </div>
                  ))}
                </div>
              </div>
              {/* Scene 4 */}
              <div className="scene absolute inset-0 grid place-items-center">
                <div className="sc-zoom flex flex-col items-center gap-4 text-center">
                  <p className="sc-in eyebrow">Step 3</p>
                  <p className="sc-in display text-4xl md:text-7xl">Become more.</p>
                  <p className="sc-in text-2xl font-semibold tracking-[-0.04em]">
                    evolv<span className="text-ember">.</span>
                  </p>
                </div>
              </div>
              <div className="absolute inset-x-0 bottom-0 flex items-center gap-4 p-4 md:p-6">
                <button onClick={toggle} aria-label={playing ? "Pause concept reel" : "Play concept reel"} className="grid size-10 shrink-0 place-items-center rounded-full bg-ivory text-ink transition active:scale-90">
                  {playing ? (
                    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                      <path fill="currentColor" d="M7 5h3v14H7zM14 5h3v14h-3z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                      <path fill="currentColor" d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>
                <div className="h-[2px] flex-1 overflow-hidden rounded bg-ivory/15">
                  <div className="film-progress h-full origin-left scale-x-0 bg-ivory" />
                </div>
                <span className="hidden text-[10px] uppercase tracking-[0.16em] text-mute sm:block">Concept reel</span>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
