"use client";

import { useRef, type ElementType } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";

type Props = {
  lines: string[];
  as?: ElementType;
  className?: string;
  /** start immediately instead of on scroll */
  immediate?: boolean;
  delay?: number;
};

/** Line-masked typographic reveal (each line slides up from under its mask). */
export function SplitHeading({ lines, as: Tag = "h2", className = "", immediate, delay = 0 }: Props) {
  const ref = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (!ref.current || prefersReducedMotion()) return;
      const inner = ref.current.querySelectorAll(".split-line > span");
      gsap.from(inner, {
        yPercent: 110,
        rotate: 2,
        duration: 1.3,
        stagger: 0.09,
        delay,
        scrollTrigger: immediate ? undefined : { trigger: ref.current, start: "top 85%", once: true },
      });
    },
    { scope: ref },
  );
  return (
    <Tag ref={ref} className={className}>
      {lines.map((l, i) => (
        <span key={i} className="split-line">
          <span>{l}</span>
        </span>
      ))}
    </Tag>
  );
}
