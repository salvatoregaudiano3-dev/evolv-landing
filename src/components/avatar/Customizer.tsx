"use client";

import { useCallback, useRef, useState } from "react";
import { gsap, useGSAP, prefersReducedMotion } from "@/lib/gsap";
import { CHARACTERS, DEFAULT_STUDIO, HAIR_TINTS, PLANNED_FEATURES, charactersFor, getCharacter, switchGender, type Gender, type StudioState } from "@/lib/avatar3d";
import { AvatarStage, type StageStatus } from "./AvatarStage";
import { CategoryIcon } from "./CategoryIcon";

type Tab = "character" | "hair" | "next";
const TABS: { id: Tab; label: string; icon: "face" | "hair" | "accessories" }[] = [
  { id: "character", label: "Character", icon: "face" },
  { id: "hair", label: "Hair colour", icon: "hair" },
  { id: "next", label: "Coming next", icon: "accessories" },
];

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-ink/70 p-1 backdrop-blur">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors duration-300 ${value === o.id ? "bg-ivory text-ink" : "text-ivory-dim hover:text-ivory"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 3 — Avatar Studio: real-time 3D prototype (state only, nothing is stored). */
export function Customizer() {
  const [s, setS] = useState<StudioState>(DEFAULT_STUDIO);
  const [tab, setTab] = useState<Tab>("character");
  const [yaw, setYaw] = useState(0);
  const [status, setStatus] = useState<StageStatus>("waiting");
  const root = useRef<HTMLDivElement>(null);
  const character = getCharacter(s.character);
  const set = (patch: Partial<StudioState>) => setS((p) => ({ ...p, ...patch }));
  const onStatus = useCallback((st: StageStatus) => setStatus(st), []);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".cz-panel", { y: 40, opacity: 0, stagger: 0.1, duration: 1.2, scrollTrigger: { trigger: root.current, start: "top 80%", once: true } });
    },
    { scope: root },
  );

  return (
    <div ref={root} className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6" data-testid="avatar-studio">
      {/* categories */}
      <div className="cz-panel no-scrollbar -mx-5 flex min-w-0 gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0" role="tablist" aria-label="Studio categories">
        {TABS.map((t) => {
          const active = t.id === tab;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`flex shrink-0 items-center gap-3 rounded-2xl border px-4 py-3 text-[14px] font-medium transition-all duration-300 lg:py-3.5 ${
                active ? "border-ivory/40 bg-gradient-to-b from-ivory/[0.12] to-ivory/[0.04] text-ivory" : "border-ivory/[0.06] bg-ivory/[0.02] text-ivory-dim hover:text-ivory"
              }`}
            >
              <CategoryIcon id={t.icon} className="size-5" />
              {t.label}
            </button>
          );
        })}
        <p className="hidden pt-4 text-[12px] leading-relaxed text-mute lg:block">
          Real-time 3D prototype. Each character is a complete, hand-made human; modular face and body editing is the next build step.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {/* stage */}
        <div className="cz-panel card relative aspect-[4/5] overflow-hidden sm:aspect-[16/12] lg:aspect-[16/10]">
          <div className="absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_42%,rgba(200,162,122,0.16),transparent_70%)]" />
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,rgba(243,238,229,0.04),transparent)]" />
          <AvatarStage character={character} hairTint={s.hairTint} view={s.view} yaw={yaw} onYaw={setYaw} onStatus={onStatus} />

          <div className="absolute left-3 top-3 md:left-4 md:top-4">
            <Segmented<Gender> label="Body type" value={s.gender} onChange={(g) => setS((p) => ({ ...switchGender(p, g), hairTint: null }))} options={[{ id: "male", label: "Male" }, { id: "female", label: "Female" }]} />
          </div>
          <div className="absolute right-3 top-3 md:right-4 md:top-4">
            <Segmented<"full" | "face"> label="Camera" value={s.view} onChange={(v) => set({ view: v })} options={[{ id: "full", label: "Body" }, { id: "face", label: "Face" }]} />
          </div>

          {/* rotation */}
          <div className="absolute inset-x-3 bottom-3 flex items-center gap-3 rounded-full bg-ink/60 px-4 py-2 backdrop-blur md:inset-x-auto md:left-4 md:w-[320px]">
            <span className="text-[11px] font-medium text-ivory-dim">Rotation</span>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={yaw}
              onChange={(e) => setYaw(Number(e.target.value))}
              aria-label="Rotate avatar"
              className="h-1 min-w-0 flex-1 cursor-pointer accent-[#f3eee5]"
            />
            <button onClick={() => setYaw(0)} className="text-[11px] text-ivory-dim transition hover:text-ivory" aria-label="Reset rotation">
              {yaw}°
            </button>
          </div>
          {status === "ready" && <p className="pointer-events-none absolute right-4 bottom-4 hidden text-[10px] uppercase tracking-[0.16em] text-mute md:block">Drag to rotate</p>}
        </div>

        {/* options */}
        <div className="cz-panel card p-4 md:p-6" role="tabpanel" aria-label={`${tab} options`}>
          {tab === "character" && (
            <div>
              <div className="mb-3 flex items-baseline justify-between gap-4">
                <h3 className="text-[15px] font-semibold">Character</h3>
                <p className="truncate text-[12px] text-mute" data-testid="character-look">{character.look}</p>
              </div>
              <div className="no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
                {charactersFor(s.gender).map((c) => {
                  const active = c.id === s.character;
                  return (
                    <button
                      key={c.id}
                      onClick={() => set({ character: c.id, hairTint: null })}
                      aria-pressed={active}
                      className={`group flex shrink-0 flex-col items-center gap-2 rounded-2xl border p-2 transition-all duration-300 active:scale-95 ${
                        active ? "border-ivory/70 bg-ivory/[0.06] shadow-[0_0_30px_rgba(243,238,229,0.12)]" : "border-ivory/[0.08] bg-ivory/[0.02] hover:border-ivory/25"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={c.thumb} alt="" width={80} height={80} loading="lazy" className="size-[72px] rounded-xl object-cover md:size-20" />
                      <span className="text-[11px] font-medium text-ivory-dim group-aria-pressed:text-ivory">{c.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-mute">Face, hairstyle, skin tone, build and outfit are part of each character. Thumbnails are renders of the same 3D models.</p>
            </div>
          )}
          {tab === "hair" && (
            <div>
              <h3 className="mb-3 text-[15px] font-semibold">Hair colour</h3>
              {character.hairMesh ? (
                <div role="radiogroup" aria-label="Hair colour" className="flex flex-wrap gap-3">
                  {HAIR_TINTS.map((h) => {
                    const active = h.value === s.hairTint;
                    return (
                      <button
                        key={h.label}
                        role="radio"
                        aria-checked={active}
                        aria-label={h.label}
                        title={h.label}
                        onClick={() => set({ hairTint: h.value })}
                        className={`relative size-11 rounded-full transition-transform duration-300 active:scale-90 md:size-12 ${active ? "ring-2 ring-ivory ring-offset-4 ring-offset-coal" : "ring-1 ring-ivory/10"}`}
                        style={{
                          background: h.value
                            ? `radial-gradient(circle at 35% 30%, rgba(255,255,255,.35), transparent 45%), ${h.value}`
                            : `url(${character.thumb}) 50% 8% / 260% no-repeat`,
                        }}
                      />
                    );
                  })}
                </div>
              ) : (
                <p className="text-[13px] text-ivory-dim">{character.label}&apos;s buzz cut is painted into the skin texture, so it can&apos;t be recoloured in this prototype.</p>
              )}
            </div>
          )}
          {tab === "next" && (
            <div>
              <h3 className="mb-1 text-[15px] font-semibold">In production</h3>
              <p className="mb-4 text-[12px] leading-relaxed text-mute">These controls need the modular avatar pipeline (separate face morphs, body shapes, hair and garments). They are not simulated here.</p>
              <ul className="flex flex-wrap gap-2">
                {PLANNED_FEATURES.map((f) => (
                  <li key={f} className="rounded-full border border-ivory/[0.08] px-3 py-1.5 text-[12px] text-mute">
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-5 border-t border-ivory/[0.06] pt-3 text-[10px] uppercase tracking-[0.16em] text-mute">
            Real-time 3D prototype · {CHARACTERS.length} characters from Microsoft Rocketbox (MIT) · not the final EVOLV avatar
          </p>
        </div>
      </div>
    </div>
  );
}
