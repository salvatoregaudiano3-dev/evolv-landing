"use client";

import { useRef, type ElementType, type ReactNode } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";

type Props = {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  delay?: number;
  y?: number;
  stagger?: number;
  /** when true, animate direct children one by one */
  childrenStagger?: boolean;
};

/** Fade + rise on scroll into view. Cheap transform/opacity only (iOS friendly). */
export function Reveal({ children, as: Tag = "div", className, delay = 0, y = 36, stagger = 0.08, childrenStagger }: Props) {
  const ref = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (!ref.current || prefersReducedMotion()) return;
      const targets = childrenStagger ? Array.from(ref.current.children) : ref.current;
      gsap.from(targets, {
        y,
        opacity: 0,
        duration: 1.2,
        delay,
        stagger,
        scrollTrigger: { trigger: ref.current, start: "top 88%", once: true },
      });
    },
    { scope: ref },
  );
  return (
    <Tag ref={ref} className={className}>
      {children}
    </Tag>
  );
}
