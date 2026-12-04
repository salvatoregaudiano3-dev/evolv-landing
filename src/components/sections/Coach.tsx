"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { PhoneFrame } from "@/components/phone/PhoneFrame";
import { CoachScreen } from "@/components/phone/Screens";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { ConceptTag } from "@/components/ui/ConceptTag";

const LINES = [
  { from: "future" as const, text: "How did today go?" },
  { from: "you" as const, text: "Ran 5k and read. Skipped the gym." },
  { from: "future" as const, text: "That's 2 of 3 — solid. I remember days like this. Tomorrow: 20 minutes of push-ups before work. Small, but it's the version of us that shows up." },
  { from: "you" as const, text: "Deal. Remind me at 7." },
];

/** 9 — Future Self AI Coach (concept). Bubbles appear in sequence on scroll. */
export function Coach() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const tl = gsap.timeline({ scrollTrigger: { trigger: ".coach-phone", start: "top 70%", once: true } });
      tl.from(".coach-bubble", { y: 16, opacity: 0, scale: 0.96, stagger: 0.7, duration: 0.6, ease: "back.out(1.6)" }).from(".coach-typing", { opacity: 0, duration: 0.3 });
    },
    { scope: root },
  );
  return (
    <section ref={root} id="coach" className="relative overflow-hidden py-28 md:py-40" aria-label="Future Self AI Coach">
      <div className="pointer-events-none absolute -right-40 top-1/4 -z-10 size-[600px] rounded-full bg-ember/10 blur-[120px]" />
      <div className="container-x grid items-center gap-14 lg:grid-cols-2">
        <div>
          <SectionHeader
            index="07"
            eyebrow="Future Self Coach"
            title={["Talk to who", "you're becoming."]}
            body="An AI coach that speaks as your future self — one year ahead. It reflects on your day, celebrates the wins and turns tomorrow into one clear, doable step."
            status="In development"
          />
          <ul className="mt-8 flex flex-col gap-3 text-[15px] text-ivory-dim">
            {["Evening check-in, in under a minute", "Next-step suggestions based on your goals", "Your tone: tough love or calm guidance"].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="size-1.5 rounded-full bg-ivory" />
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-md text-[12px] leading-relaxed text-mute">
            A motivational tool — not medical, nutritional or psychological advice. Conversation shown is a scripted example.
          </p>
        </div>
        <div className="coach-phone flex flex-col items-center gap-5">
          <PhoneFrame label="Future Self Coach conversation preview" className="w-[280px]">
            <CoachScreen lines={LINES} />
          </PhoneFrame>
          <ConceptTag>Scripted example</ConceptTag>
        </div>
      </div>
    </section>
  );
}
