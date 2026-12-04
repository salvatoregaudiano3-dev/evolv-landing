"use client";

import { useEffect, useState } from "react";
import { Lockup } from "@/components/brand/Logo";

const LINKS = [
  { href: "#avatar", label: "Avatar" },
  { href: "#progress", label: "Progress" },
  { href: "#app", label: "App" },
  { href: "#coach", label: "Coach" },
  { href: "#faq", label: "FAQ" },
];

export function Nav() {
  const [hidden, setHidden] = useState(false);
  const [solid, setSolid] = useState(false);
  const [overStudio, setOverStudio] = useState(false);
  // The nav must never sit on top of the avatar studio controls (iPhone overlap fix):
  // hide it while the studio occupies the top band of the viewport.
  useEffect(() => {
    const el = document.querySelector("[data-testid=avatar-studio]");
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setOverStudio(e.isIntersecting), { rootMargin: "0px 0px -80% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    let last = window.scrollY;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        setSolid(y > 40);
        setHidden(y > 400 && y > last + 4);
        if (y < last - 4) setHidden(false);
        last = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav
      className={`fixed inset-x-0 top-0 z-50 transition-transform duration-500 ease-[var(--ease-out-expo)] ${hidden || overStudio ? "-translate-y-full" : ""}`}
      style={{ paddingTop: "env(safe-area-inset-top)" }}
      aria-label="Main"
      data-hidden={hidden || overStudio}
    >
      <div className={`container-x mt-3 flex h-14 items-center justify-between rounded-full transition-colors duration-500 md:mt-4 ${solid ? "glass" : ""}`} style={{ maxWidth: 1180 }}>
        <a href="#top" className="flex items-center text-xl md:text-[22px]" aria-label="EVOLV home">
          <Lockup />
        </a>
        <div className="hidden items-center gap-8 text-[13px] font-medium text-ivory-dim md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="transition-colors hover:text-ivory">
              {l.label}
            </a>
          ))}
        </div>
        <a
          href="#waitlist"
          className="group relative inline-flex h-10 items-center gap-2 overflow-hidden rounded-full bg-ivory px-5 text-[13px] font-semibold text-ink transition-transform active:scale-95"
        >
          <span>Join waitlist</span>
          <span aria-hidden className="transition-transform duration-500 group-hover:translate-x-0.5">→</span>
        </a>
      </div>
    </nav>
  );
}
