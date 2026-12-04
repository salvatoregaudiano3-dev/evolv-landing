"use client";

import { useEffect, useRef, useState } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { Mannequin, VIEWBOX } from "./Mannequin";
import {
  CATEGORIES,
  DEFAULT_AVATAR,
  EYE_COLORS,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_COLORS,
  SKIN_TONES,
  toggleAccessory,
  type AvatarConfig,
  type CategoryId,
} from "@/lib/avatar";
import { CategoryIcon } from "./CategoryIcon";

function Swatches({ items, value, onChange, label }: { items: { value: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-3">
      {items.map((c) => {
        const active = c.value === value;
        return (
          <button
            key={c.value}
            role="radio"
            aria-checked={active}
            aria-label={c.label}
            onClick={() => onChange(c.value)}
            className={`relative size-11 rounded-full transition-transform duration-300 active:scale-90 md:size-12 ${active ? "ring-2 ring-ivory ring-offset-4 ring-offset-coal" : "ring-1 ring-ivory/10"}`}
            style={{ background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,.35), transparent 45%), ${c.value}` }}
          />
        );
      })}
    </div>
  );
}

function Tile({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`group flex shrink-0 flex-col items-center gap-2 rounded-2xl border p-2 transition-all duration-300 active:scale-95 ${
        active ? "border-ivory/70 bg-ivory/[0.06] shadow-[0_0_30px_rgba(243,238,229,0.12)]" : "border-ivory/[0.08] bg-ivory/[0.02] hover:border-ivory/25"
      }`}
    >
      <div className="size-[72px] overflow-hidden rounded-xl bg-gradient-to-b from-graphite to-coal md:size-20">{children}</div>
      <span className="text-[11px] font-medium text-ivory-dim group-aria-pressed:text-ivory">{label}</span>
    </button>
  );
}

/** 3 — Interactive character customisation demo (state only, nothing is stored). */
export function Customizer() {
  const [cfg, setCfg] = useState<AvatarConfig>(DEFAULT_AVATAR);
  const [cat, setCat] = useState<CategoryId>("hair");
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const view = CATEGORIES.find((c) => c.id === cat)!.view;
  const set = <K extends keyof AvatarConfig>(k: K, v: AvatarConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));

  // Camera: tween between bust and full-body framing.
  useEffect(() => {
    if (!svg.current) return;
    if (prefersReducedMotion()) {
      svg.current.setAttribute("viewBox", VIEWBOX[view]);
      return;
    }
    gsap.to(svg.current, { attr: { viewBox: VIEWBOX[view] }, duration: 1.1, ease: "expo.inOut" });
  }, [view]);

  // Variant transition: a short "re-materialise" pulse whenever the look changes.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!stage.current || prefersReducedMotion()) return;
    gsap.fromTo(stage.current.querySelector(".stage-figure"), { opacity: 0.55, scale: 0.985 }, { opacity: 1, scale: 1, duration: 0.6, ease: "power3.out" });
    gsap.fromTo(stage.current.querySelector(".stage-scan"), { yPercent: -100, opacity: 0.9 }, { yPercent: 100, opacity: 0, duration: 0.8, ease: "power2.inOut" });
  }, [cfg]);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".cz-panel", { y: 40, opacity: 0, stagger: 0.1, duration: 1.2, scrollTrigger: { trigger: stage.current, start: "top 80%", once: true } });
    },
    { scope: stage },
  );

  const random = () => {
    const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
    setCfg({
      hair: pick(HAIR_STYLES).id,
      hairColor: pick(HAIR_COLORS).value,
      face: pick(["oval", "square", "angular"] as const),
      eyes: pick(EYE_COLORS).value,
      beard: pick(["none", "stubble", "short", "full"] as const),
      skin: pick(SKIN_TONES).value,
      build: pick(["lean", "athletic", "strong"] as const),
      outfit: pick(["tee", "hoodie", "tank"] as const),
      outfitColor: pick(OUTFIT_COLORS).value,
      accessories: (["watch", "chain", "glasses"] as const).filter(() => Math.random() > 0.6),
    });
  };

  const thumb = (patch: Partial<AvatarConfig>, v: "bust" | "full" = "bust") => (
    <Mannequin config={{ ...cfg, ...patch }} view={v} aura={0} className="h-full w-full" title="" />
  );

  return (
    <div ref={stage} className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6">
      {/* categories */}
      <div className="cz-panel no-scrollbar -mx-5 flex min-w-0 gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0" role="tablist" aria-label="Customisation categories">
        {CATEGORIES.map((c) => {
          const active = c.id === cat;
          return (
            <button
              key={c.id}
              role="tab"
              aria-selected={active}
              onClick={() => setCat(c.id)}
              className={`flex shrink-0 items-center gap-3 rounded-2xl border px-4 py-3 text-[14px] font-medium transition-all duration-300 lg:py-3.5 ${
                active ? "border-ivory/40 bg-gradient-to-b from-ivory/[0.12] to-ivory/[0.04] text-ivory" : "border-ivory/[0.06] bg-ivory/[0.02] text-ivory-dim hover:text-ivory"
              }`}
            >
              <CategoryIcon id={c.id} className="size-5" />
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {/* stage */}
        <div className="cz-panel card relative aspect-[4/5] overflow-hidden sm:aspect-[16/12] lg:aspect-[16/10]">
          <div className="absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_40%,rgba(200,162,122,0.18),transparent_70%)]" />
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,rgba(243,238,229,0.04),transparent)]" />
          <div className="stage-figure absolute inset-0">
            <Mannequin ref={svg} config={cfg} view="bust" aura={0.25} className="h-full w-full" />
          </div>
          <div className="stage-scan pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-ivory/10 to-transparent opacity-0" />
          <div className="absolute left-4 top-4 flex gap-2">
            <span className="rounded-full bg-ink/60 px-3 py-1.5 text-[11px] text-ivory-dim backdrop-blur">{view === "bust" ? "Close-up" : "Full body"}</span>
          </div>
          <div className="absolute right-4 top-4 flex gap-2">
            <button onClick={random} className="rounded-full bg-ink/60 px-3 py-1.5 text-[11px] font-medium text-ivory backdrop-blur transition active:scale-95">
              Randomise
            </button>
            <button onClick={() => setCfg(DEFAULT_AVATAR)} className="rounded-full bg-ink/60 px-3 py-1.5 text-[11px] font-medium text-ivory-dim backdrop-blur transition active:scale-95">
              Reset
            </button>
          </div>
          <p className="absolute bottom-3 left-4 right-4 text-[10px] uppercase tracking-[0.16em] text-mute">Preview mannequin · final 3D avatar in production</p>
        </div>

        {/* options */}
        <div className="cz-panel card p-4 md:p-6" role="tabpanel" aria-label={`${cat} options`}>
          {cat === "hair" && (
            <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
              <div>
                <h3 className="mb-3 text-[15px] font-semibold">Hair style</h3>
                <div className="no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
                  {HAIR_STYLES.map((h) => (
                    <Tile key={h.id} active={cfg.hair === h.id} onClick={() => set("hair", h.id)} label={h.label}>
                      {thumb({ hair: h.id, beard: "none", accessories: [] })}
                    </Tile>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="mb-3 text-[15px] font-semibold">Hair colour</h3>
                <Swatches items={HAIR_COLORS} value={cfg.hairColor} onChange={(v) => set("hairColor", v)} label="Hair colour" />
              </div>
            </div>
          )}
          {cat === "face" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Face shape</h3>
              <div className="flex gap-2.5">
                {(["oval", "square", "angular"] as const).map((f) => (
                  <Tile key={f} active={cfg.face === f} onClick={() => set("face", f)} label={f[0].toUpperCase() + f.slice(1)}>
                    {thumb({ face: f, beard: "none" })}
                  </Tile>
                ))}
              </div>
            </div>
          )}
          {cat === "eyes" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Eye colour</h3>
              <Swatches items={EYE_COLORS} value={cfg.eyes} onChange={(v) => set("eyes", v)} label="Eye colour" />
            </div>
          )}
          {cat === "beard" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Beard</h3>
              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                {(["none", "stubble", "short", "full"] as const).map((b) => (
                  <Tile key={b} active={cfg.beard === b} onClick={() => set("beard", b)} label={b === "none" ? "Clean" : b[0].toUpperCase() + b.slice(1)}>
                    {thumb({ beard: b })}
                  </Tile>
                ))}
              </div>
            </div>
          )}
          {cat === "skin" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Skin tone</h3>
              <Swatches items={SKIN_TONES} value={cfg.skin} onChange={(v) => set("skin", v)} label="Skin tone" />
            </div>
          )}
          {cat === "body" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Build</h3>
              <div className="flex gap-2.5">
                {(["lean", "athletic", "strong"] as const).map((b) => (
                  <Tile key={b} active={cfg.build === b} onClick={() => set("build", b)} label={b[0].toUpperCase() + b.slice(1)}>
                    {thumb({ build: b }, "full")}
                  </Tile>
                ))}
              </div>
            </div>
          )}
          {cat === "clothing" && (
            <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
              <div>
                <h3 className="mb-3 text-[15px] font-semibold">Outfit</h3>
                <div className="flex gap-2.5">
                  {(
                    [
                      ["tee", "Training tee"],
                      ["hoodie", "Hoodie"],
                      ["tank", "Tank"],
                    ] as const
                  ).map(([o, l]) => (
                    <Tile key={o} active={cfg.outfit === o} onClick={() => set("outfit", o)} label={l}>
                      {thumb({ outfit: o }, "full")}
                    </Tile>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="mb-3 text-[15px] font-semibold">Colour</h3>
                <Swatches items={OUTFIT_COLORS} value={cfg.outfitColor} onChange={(v) => set("outfitColor", v)} label="Outfit colour" />
              </div>
            </div>
          )}
          {cat === "accessories" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Accessories</h3>
              <div className="flex gap-2.5">
                {(
                  [
                    ["watch", "Watch"],
                    ["chain", "Chain"],
                    ["glasses", "Glasses"],
                  ] as const
                ).map(([a, l]) => (
                  <Tile key={a} active={cfg.accessories.includes(a)} onClick={() => set("accessories", toggleAccessory(cfg.accessories, a))} label={l}>
                    {thumb({ accessories: [a] }, a === "watch" ? "full" : "bust")}
                  </Tile>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
