import type { SVGProps } from "react";

/**
 * Official EVOLV three-peak mountain.
 * Vector traced from the supplied raster `EVOLV-logo-originale.png`
 * (see ASSET_REQUIREMENTS.md — replace with the designer's master SVG when available).
 */
export const MOUNTAIN_PATH =
  "M0 219 L95 84 L126 118 L206 0 L293 117 L312 92 L400 216 L318 145 L312 178 L289 156 L254 110 L243 119 L212 84 L170 135 L156 117 L120 160 L100 178 L89 146Z";

export function Mountain({ title = "EVOLV", ...props }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg viewBox="0 0 400 220" fill="currentColor" role="img" aria-label={title} {...props}>
      <path d={MOUNTAIN_PATH} />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-semibold tracking-[-0.045em] ${className}`} aria-label="evolv.">
      evolv<span className="text-ember">.</span>
    </span>
  );
}

export function Lockup({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Mountain className="h-[0.9em] w-auto" title="" aria-hidden />
      <Wordmark />
    </span>
  );
}
