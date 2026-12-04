"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { PhoneFrame } from "@/components/phone/PhoneFrame";
import { Ring } from "@/components/ui/Ring";
import { Mountain } from "@/components/brand/Logo";
import { SectionHeader } from "@/components/ui/SectionHeader";

const NOTES = [
  { t: "now", title: "Your future self is waiting", body: "20 push-ups before work. You promised." },
  { t: "2h ago", title: "Streak: 12 days", body: "Don't break the chain tonight — 10 pages is enough." },
  { t: "Yesterday", title: "Level 12 reached", body: "Discipline +4. Your avatar unlocked a new outfit." },
];

/** 11 — Lock-screen notifications + home-screen widgets (concept). */
export function Widgets() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".lock-note", { y: -40, opacity: 0, scale: 0.94, stagger: 0.25, duration: 1, ease: "expo.out", scrollTrigger: { trigger: ".lock-phone", start: "top 65%", once: true } });
      gsap.from(".widget", { y: 40, opacity: 0, stagger: 0.12, duration: 1.2, scrollTrigger: { trigger: ".widgets", start: "top 80%", once: true } });
    },
    { scope: root },
  );
  return (
    <section ref={root} id="widgets" className="relative py-28 md:py-40" aria-label="Widgets and notifications">
      <div className="container-x">
        <SectionHeader index="09" eyebrow="Widgets & notifications" title={["A nudge,", "not a nag."]} body="Motivation where you already look: your lock screen and home screen. Few notifications, each one worth reading." status="Concept" />
        <div className="mt-14 grid items-center gap-12 md:mt-20 lg:grid-cols-2">
          <div className="lock-phone flex justify-center">
            <PhoneFrame label="Lock screen notifications preview" className="w-[280px]">
              <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_10%,#3a2f26,#0d0d0f_70%)]" />
              <svg viewBox="0 0 400 200" className="absolute inset-x-0 bottom-0 w-full opacity-60" aria-hidden>
                <path d="M0 200 L80 110 L130 150 L210 40 L290 140 L330 100 L400 170 L400 200Z" fill="#141416" />
              </svg>
              <div className="relative flex flex-col items-center pt-6 text-ivory">
                <p className="text-[11px] text-ivory-dim">Thursday 4 December</p>
                <p className="text-[64px] font-semibold leading-none tracking-[-0.04em]">9:41</p>
              </div>
              <div className="relative mt-5 flex flex-col gap-2 px-3">
                {NOTES.map((n) => (
                  <div key={n.title} className="lock-note glass rounded-[18px] p-3">
                    <div className="flex items-center gap-2">
                      <span className="grid size-5 place-items-center rounded-md bg-ink">
                        <Mountain className="w-3 text-ivory" title="" />
                      </span>
                      <span className="text-[9px] font-semibold tracking-wide">EVOLV</span>
                      <span className="ml-auto text-[8px] text-mute">{n.t}</span>
                    </div>
                    <p className="mt-1.5 text-[10.5px] font-semibold">{n.title}</p>
                    <p className="text-[10px] leading-snug text-ivory-dim">{n.body}</p>
                  </div>
                ))}
              </div>
            </PhoneFrame>
          </div>
          <div className="widgets grid grid-cols-2 gap-4">
            <div className="widget card flex aspect-square flex-col justify-between rounded-[32px] p-5">
              <Ring value={0.75} size={84} stroke={8} label="Level progress 75%">
                <span className="text-lg font-semibold">12</span>
              </Ring>
              <div>
                <p className="text-[13px] font-semibold">Level 12</p>
                <p className="text-[11px] text-mute">250 XP to go</p>
              </div>
            </div>
            <div className="widget card flex aspect-square flex-col justify-between rounded-[32px] p-5">
              <p className="text-5xl font-semibold tracking-[-0.05em]">12</p>
              <div>
                <p className="text-[13px] font-semibold">day streak</p>
                <div className="mt-2 flex gap-1">
                  {Array.from({ length: 7 }).map((_, i) => (
                    <span key={i} className={`h-2 flex-1 rounded-full ${i < 6 ? "bg-ivory" : "bg-ivory/15"}`} />
                  ))}
                </div>
              </div>
            </div>
            <div className="widget card col-span-2 flex items-center justify-between gap-4 rounded-[32px] p-5">
              <div>
                <p className="eyebrow">Today&apos;s quests</p>
                <ul className="mt-3 flex flex-col gap-2 text-[13px]">
                  {[
                    ["Run 5 km", true],
                    ["Read 30 pages", true],
                    ["Gym · push day", false],
                  ].map(([q, d]) => (
                    <li key={q as string} className="flex items-center gap-2.5">
                      <span className={`size-3.5 rounded-full border ${d ? "border-ivory bg-ivory" : "border-ivory/30"}`} />
                      <span className={d ? "text-ivory-dim line-through decoration-ivory/30" : ""}>{q as string}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Ring value={0.66} size={72} stroke={7} color="#C8A27A" label="Two of three quests done">
                <span className="text-[13px] font-semibold">2/3</span>
              </Ring>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
