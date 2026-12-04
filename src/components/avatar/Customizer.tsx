"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import type { CategoryId } from "@/lib/avatar";
import {
  ACCESSORIES,
  BEARD,
  BUILD,
  DEFAULTS,
  EYES,
  FACE,
  HAIR,
  HAIR_COLOR,
  OUTFIT,
  SKIN,
  resolveLayers,
  switchGender,
  type Config,
  type Framing,
  type Opt,
  type ResolvedLayer,
} from "@/lib/renderStudio";
import available from "@/lib/render-available.json";
import { CategoryIcon } from "./CategoryIcon";

const AVAILABLE = new Set<string>(available as string[]);

const CATS: { id: CategoryId; label: string; framing: Framing }[] = [
  { id: "hair", label: "Hair", framing: "portrait" },
  { id: "face", label: "Face", framing: "portrait" },
  { id: "eyes", label: "Eyes", framing: "portrait" },
  { id: "beard", label: "Beard", framing: "portrait" },
  { id: "skin", label: "Skin tone", framing: "full" },
  { id: "body", label: "Build", framing: "full" },
  { id: "clothing", label: "Clothing", framing: "full" },
  { id: "accessories", label: "Accessories", framing: "full" },
];

/* ───────────── one layer: real image with cross-fade, or a labelled blueprint ───────────── */

function Layer({ r, framing, index }: { r: ResolvedLayer; framing: Framing; index: number }) {
  const ready = AVAILABLE.has(r.file);
  const [shown, setShown] = useState<string[]>(ready ? [r.file] : []);

  // Preload the next image, then cross-fade (the previous one fades out underneath).
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const img = new Image();
    img.src = r.file;
    img.decode().catch(() => undefined).then(() => alive && setShown((s) => (s[s.length - 1] === r.file ? s : [...s.slice(-1), r.file])));
    return () => {
      alive = false;
    };
  }, [r.file, ready]);

  if (ready) {
    return (
      <>
        {shown.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={src}
            src={src}
            alt=""
            draggable={false}
            className="absolute inset-0 h-full w-full object-contain"
            style={{ zIndex: index, animation: i === shown.length - 1 && shown.length > 1 ? "layer-in 420ms var(--ease-out-expo) both" : undefined }}
          />
        ))}
      </>
    );
  }

  const [x, y, w, h] = r.layer.zone[framing];
  if (!w) return null;
  return (
    <div
      key={r.file}
      className="absolute rounded-[10px] border border-dashed border-ivory/25 bg-ivory/[0.025]"
      style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, zIndex: index, animation: "layer-in 420ms var(--ease-out-expo) both" }}
      data-layer={r.layer.id}
    >
      <span className="absolute left-1.5 top-1 max-w-[calc(100%-12px)] truncate text-[9px] font-medium uppercase tracking-[0.12em] text-ivory/50">{r.layer.label}</span>
    </div>
  );
}

/* ───────────── small UI atoms ───────────── */

function Choice({ opts, value, onChange, label }: { opts: Opt[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {opts.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.id)}
            className={`flex shrink-0 items-center gap-2 rounded-2xl border px-4 py-3 text-[13px] font-medium transition-all duration-300 active:scale-95 ${
              active ? "border-ivory/70 bg-ivory/[0.07] text-ivory shadow-[0_0_30px_rgba(243,238,229,0.10)]" : "border-ivory/[0.08] bg-ivory/[0.02] text-ivory-dim hover:border-ivory/25"
            }`}
          >
            {o.swatch && <span className="size-4 rounded-full ring-1 ring-ivory/15" style={{ background: o.swatch }} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-3 text-[15px] font-semibold">{title}</h3>
      {children}
    </div>
  );
}

/* ───────────── configurator ───────────── */

/** 3 — Avatar Studio, interactive concept built from interchangeable pre-rendered layers. */
export function Customizer() {
  const [cfg, setCfg] = useState<Config>(DEFAULTS.m);
  const [cat, setCat] = useState<CategoryId>("hair");
  const [framingOverride, setFramingOverride] = useState<Framing | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const framing = framingOverride ?? CATS.find((c) => c.id === cat)!.framing;
  const layers = useMemo(() => resolveLayers(cfg, framing), [cfg, framing]);
  const readyCount = layers.filter((l) => AVAILABLE.has(l.file)).length;
  const set = (patch: Partial<Config>) => setCfg((c) => ({ ...c, ...patch }));
  const cats = CATS.filter((c) => !(c.id === "beard" && cfg.gender === "f"));

  // Framing change: a short camera-like push, so switching between body and portrait reads as one move.
  const firstFraming = useRef(true);
  useEffect(() => {
    if (firstFraming.current) {
      firstFraming.current = false;
      return;
    }
    if (!stage.current || prefersReducedMotion()) return;
    gsap.fromTo(stage.current, { scale: framing === "portrait" ? 0.94 : 1.06, opacity: 0.4 }, { scale: 1, opacity: 1, duration: 0.7, ease: "expo.out" });
  }, [framing]);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".cz-panel", { y: 40, opacity: 0, stagger: 0.1, duration: 1.2, scrollTrigger: { trigger: root.current, start: "top 80%", once: true } });
    },
    { scope: root },
  );

  const pickCat = (id: CategoryId) => {
    setCat(id);
    setFramingOverride(null);
  };

  return (
    <div ref={root} className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6" data-testid="avatar-studio">
      {/* categories */}
      <div className="cz-panel no-scrollbar -mx-5 flex min-w-0 gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0" role="tablist" aria-label="Customisation categories">
        {cats.map((c) => {
          const active = c.id === cat;
          return (
            <button
              key={c.id}
              role="tab"
              aria-selected={active}
              onClick={() => pickCat(c.id)}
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
          <div className="absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_42%,rgba(200,162,122,0.16),transparent_70%)]" />
          <div ref={stage} className="absolute inset-y-0 left-1/2 aspect-[3/4] h-full -translate-x-1/2" data-testid="render-stage" data-framing={framing}>
            {layers.map((r, i) => (
              <Layer key={r.layer.id} r={r} framing={framing} index={i + 1} />
            ))}
          </div>
          {readyCount === 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 z-20 flex -translate-y-1/2 justify-center px-6">
              <p className="max-w-[260px] rounded-2xl bg-ink/75 px-4 py-3 text-center text-[12px] leading-relaxed text-ivory-dim backdrop-blur">
                Final renders are in production. The frame shows the layer slots each choice swaps.
              </p>
            </div>
          )}

          <div className="absolute left-3 top-3 z-30 md:left-4 md:top-4">
            <div role="radiogroup" aria-label="Body type" className="flex rounded-full bg-ink/70 p-1 backdrop-blur">
              {(
                [
                  ["m", "Male"],
                  ["f", "Female"],
                ] as const
              ).map(([g, l]) => (
                <button
                  key={g}
                  role="radio"
                  aria-checked={cfg.gender === g}
                  onClick={() => {
                    setCfg((c) => switchGender(c, g));
                    if (g === "f" && cat === "beard") setCat("hair");
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors duration-300 ${cfg.gender === g ? "bg-ivory text-ink" : "text-ivory-dim hover:text-ivory"}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="absolute right-3 top-3 z-30 md:right-4 md:top-4">
            <div role="radiogroup" aria-label="Framing" className="flex rounded-full bg-ink/70 p-1 backdrop-blur">
              {(
                [
                  ["full", "Body"],
                  ["portrait", "Face"],
                ] as const
              ).map(([f, l]) => (
                <button
                  key={f}
                  role="radio"
                  aria-checked={framing === f}
                  onClick={() => setFramingOverride(f)}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors duration-300 ${framing === f ? "bg-ivory text-ink" : "text-ivory-dim hover:text-ivory"}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <p className="absolute bottom-3 left-4 right-4 z-30 text-[10px] uppercase tracking-[0.16em] text-mute">Interactive concept · pre-rendered images · not a real-time 3D model</p>
        </div>

        {/* options */}
        <div className="cz-panel card p-4 md:p-6" role="tabpanel" aria-label={`${cat} options`}>
          <div className="flex flex-col gap-6">
            {cat === "hair" && (
              <>
                <Group title="Hair style">
                  <Choice label="Hair style" opts={HAIR[cfg.gender]} value={cfg.hair} onChange={(v) => set({ hair: v })} />
                </Group>
                <Group title="Hair colour">
                  <Choice label="Hair colour" opts={HAIR_COLOR} value={cfg.hairColor} onChange={(v) => set({ hairColor: v })} />
                </Group>
              </>
            )}
            {cat === "face" && (
              <Group title="Face shape">
                <Choice label="Face shape" opts={FACE[cfg.gender]} value={cfg.face} onChange={(v) => set({ face: v })} />
              </Group>
            )}
            {cat === "eyes" && (
              <Group title="Eye colour">
                <Choice label="Eye colour" opts={EYES} value={cfg.eyes} onChange={(v) => set({ eyes: v })} />
              </Group>
            )}
            {cat === "beard" && cfg.gender === "m" && (
              <Group title="Beard">
                <Choice label="Beard" opts={BEARD} value={cfg.beard} onChange={(v) => set({ beard: v })} />
                <p className="mt-2 text-[12px] text-mute">Beard colour follows the hair colour.</p>
              </Group>
            )}
            {cat === "skin" && (
              <Group title="Skin tone">
                <Choice label="Skin tone" opts={SKIN} value={cfg.skin} onChange={(v) => set({ skin: v })} />
              </Group>
            )}
            {cat === "body" && (
              <Group title="Build">
                <Choice label="Build" opts={BUILD} value={cfg.build} onChange={(v) => set({ build: v })} />
              </Group>
            )}
            {cat === "clothing" && (
              <Group title="Outfit · black performance line">
                <Choice label="Outfit" opts={OUTFIT[cfg.gender]} value={cfg.outfit} onChange={(v) => set({ outfit: v })} />
              </Group>
            )}
            {cat === "accessories" && (
              <Group title="Accessories">
                <div className="flex flex-wrap gap-2">
                  {ACCESSORIES.map((a) => {
                    const on = cfg.accessories.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        aria-pressed={on}
                        onClick={() => set({ accessories: on ? cfg.accessories.filter((x) => x !== a.id) : [...cfg.accessories, a.id] })}
                        className={`rounded-2xl border px-4 py-3 text-[13px] font-medium transition-all duration-300 active:scale-95 ${
                          on ? "border-ivory/70 bg-ivory/[0.07] text-ivory" : "border-ivory/[0.08] bg-ivory/[0.02] text-ivory-dim hover:border-ivory/25"
                        }`}
                      >
                        {a.label}
                      </button>
                    );
                  })}
                </div>
              </Group>
            )}
          </div>

          <details className="mt-6 border-t border-ivory/[0.06] pt-4" data-testid="layer-stack">
            <summary className="cursor-pointer text-[12px] font-medium text-ivory-dim">
              Render layers for this look · {layers.length} images · {readyCount} rendered
            </summary>
            <ol className="mt-3 flex flex-col gap-1.5">
              {[...layers].reverse().map((r) => (
                <li key={r.layer.id} className="flex items-baseline justify-between gap-3 text-[11px]">
                  <span className="shrink-0 text-ivory-dim">{r.layer.label}</span>
                  <code className="min-w-0 truncate text-mute">{r.file.split("/").pop()}</code>
                  <span className={`shrink-0 ${AVAILABLE.has(r.file) ? "text-ivory" : "text-mute"}`}>{AVAILABLE.has(r.file) ? "ready" : "pending"}</span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      </div>
    </div>
  );
}
