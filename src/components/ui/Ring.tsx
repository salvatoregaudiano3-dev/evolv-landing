"use client";

import { useRef } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";

/** Circular progress indicator (Bevel-like), animates its stroke on view. */
export function Ring({
  value,
  size = 64,
  stroke = 6,
  color = "#F3EEE5",
  track = "rgba(243,238,229,0.1)",
  children,
  className = "",
  label,
}: {
  value: number; // 0..1
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: React.ReactNode;
  className?: string;
  label?: string;
}) {
  const ref = useRef<SVGCircleElement>(null);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  useGSAP(() => {
    if (!ref.current) return;
    const target = c * (1 - value);
    if (prefersReducedMotion()) {
      gsap.set(ref.current, { strokeDashoffset: target });
      return;
    }
    gsap.fromTo(
      ref.current,
      { strokeDashoffset: c },
      {
        strokeDashoffset: target,
        duration: 1.8,
        ease: "power3.out",
        scrollTrigger: { trigger: ref.current, start: "top 92%", once: true },
      },
    );
  }, [value, c]);
  return (
    <div className={`relative inline-grid place-items-center ${className}`} style={{ width: size, height: size }} role={label ? "img" : undefined} aria-label={label}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle
          ref={ref}
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value)}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}
