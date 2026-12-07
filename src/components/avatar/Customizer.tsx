"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { gsap, prefersReducedMotion } from "@/lib/gsap";
import {
  DEFAULTS,
  applyEditorOption,
  chooseTier,
  fromJSON,
  rasterTier,
  switchGender,
  toJSON,
  type AvatarConfig,
  type EditorModel,
  type EditorOption,
  type EditorSectionId,
  type EditorSlot,
  type EditorSlotId,
  type EditorView,
  type Gender,
  type RasterEngine,
} from "@/avatar-engine";
import { RasterAvatar } from "./RasterAvatar";
import { decode, prefetch, whenIdle } from "./rasterCache";
import { cropThumb, type Region } from "./cropThumb";
import { ENG, hasDerivedEyes, studioEngine, studioModel, v5DataCount } from "./studioEngine";

export const STORAGE_KEY = "evolv.avatar.v1";
/** "dev" = internal studio (planned options, engine status). Set with ?studio=dev, cleared with ?studio=public. */
const STUDIO_KEY = "evolv.avatar.studio";
const UNDO_DEPTH = 30;

/** Short tab names (mobile chips); the panel shows the model's full slot label. */
const TAB_LABEL: Record<EditorSlotId, string> = {
  preset: "Face",
  skin: "Skin",
  eyeColor: "Eyes",
  face: "Face shape",
  eyes: "Eye shape",
  brows: "Brows",
  nose: "Nose",
  lips: "Lips",
  hair: "Hair",
  hairColor: "Hair colour",
  beard: "Beard",
  build: "Build",
  top: "Top",
  bottom: "Bottom",
  shoes: "Shoes",
  accessories: "Extras",
};
/** Camera each section frames when one of its slots is opened. */
const SECTION_VIEW: Record<EditorSectionId, EditorView> = {
  face: "face",
  hair: "bust",
  body: "full",
  outfit: "bust",
  accessories: "bust",
};
const VIEW_LABEL: Record<EditorView, string> = { face: "Face", bust: "Bust", full: "Full" };

type Tab = { slot: EditorSlot; section: EditorSectionId; sectionLabel: string };

/** Slots the studio offers as tabs: public = only slots with working options; dev = every slot. */
function tabsOf(m: EditorModel, dev: boolean): Tab[] {
  return m.sections.flatMap((s) =>
    s.slots
      .filter((sl) => dev || sl.working.length > 0)
      .map((slot) => ({ slot, section: s.id, sectionLabel: s.label })),
  );
}

/**
 * What the stage draws: the master's look, plus the user's choice in every slot where that choice is a working
 * option of the editor model. Anything else (an imported value, an option that needs art) stays the master, so
 * the stage never shows a pick that the art cannot draw.
 */
function lookOf(c: AvatarConfig, m: EditorModel, eng: RasterEngine = ENG): AvatarConfig {
  let out = eng.masterLook(c, DEFAULTS[c.gender]);
  for (const s of m.sections)
    for (const sl of s.slots) {
      if (sl.kind === "multi") {
        const ok = new Set(sl.working.map((o) => o.id));
        out = { ...out, accessories: [...new Set([...out.accessories, ...c.accessories.filter((a) => ok.has(a))])] };
        continue;
      }
      const pick = sl.working.find((o) => o.selected);
      if (pick) out = { ...out, ...pick.patch };
    }
  return out;
}

/** Square region of the bust canvas a client-side thumbnail shows for a slot (from the master's anchors). */
function regionOf(slot: EditorSlotId, g: Gender): Region {
  const a = ENG.RASTER_MASTERS[g].anchors;
  const ex = (a.eyeL[0] + a.eyeR[0]) / 2;
  const ey = (a.eyeL[1] + a.eyeR[1]) / 2;
  const d = a.eyeR[0] - a.eyeL[0];
  const ear = a.earR[0] - a.earL[0];
  let [cx, cy, side] = [ex, (a.top[1] + a.chin[1]) / 2, (a.chin[1] - a.top[1]) * 1.15];
  if (slot === "eyeColor" || slot === "eyes") [cx, cy, side] = [ex, ey, d * 1.45];
  else if (slot === "brows") [cx, cy, side] = [ex, ey - d * 0.2, d * 1.6];
  else if (slot === "nose" || slot === "lips") [cx, cy, side] = [ex, (ey + a.chin[1]) / 2, ear * 0.9];
  else if (slot === "hair" || slot === "hairColor") [cx, cy, side] = [ex, a.top[1] + ear * 0.6, ear * 1.55];
  else if (slot === "beard") [cx, cy, side] = [a.mouth[0], a.mouth[1], ear * 1.15];
  else if (!["preset", "skin", "face"].includes(slot)) [cx, cy, side] = [a.neck[0], a.neck[1] + ear * 0.5, ear * 2.4];
  return [cx - side / 2, cy - side / 2, side];
}

/**
 * Look a client-side crop thumbnail is drawn on: the base's master look (not the user's current look), so each
 * option has ONE crop for the whole session. Following the current look re-encoded every crop on each change and
 * every new blob URL was a new decoded image in Chromium's cache (measured: +7 MB RSS per 100 actions).
 */
const cropBases: Partial<Record<Gender, AvatarConfig>> = {};
const cropBase = (g: Gender): AvatarConfig => (cropBases[g] ??= ENG.masterLook(DEFAULTS[g], DEFAULTS[g]));

/* ─────────────── small building blocks ─────────────── */

function Segmented<T extends string>({
  value,
  onChange,
  items,
  label,
  disabled = [],
  why,
}: {
  value: T;
  onChange: (v: T) => void;
  items: [T, string][];
  label: string;
  disabled?: T[];
  why?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-full bg-ink/70 p-1 ring-1 ring-ivory/10 backdrop-blur"
    >
      {items.map(([v, l]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          disabled={disabled.includes(v)}
          title={disabled.includes(v) ? (why ?? "Not illustrated yet") : undefined}
          onClick={() => onChange(v)}
          className={`min-h-11 rounded-full px-3.5 text-[12px] font-semibold transition-colors duration-300 disabled:cursor-not-allowed disabled:opacity-35 ${value === v ? "bg-ivory text-ink" : "text-ivory-dim hover:text-ivory"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/**
 * Static thumbnail of an illustrated option (288 px WebP generated by build_parts.py), or a client-side crop of the
 * option's composed look. Native lazy loading, placeholder colour, fade-in once decoded. One <img> per tile.
 */
function Thumb({ src, color }: { src?: string; color?: string }) {
  return (
    <span
      className="absolute inset-0"
      style={
        color
          ? { background: `radial-gradient(60% 60% at 50% 40%, ${color}55, transparent 78%)` }
          : undefined
      }
    >
      {src && (
        // eslint-disable-next-line @next/next/no-img-element -- static / blob thumbnail, lazy, no optimisation needed
        <img
          src={src}
          alt=""
          width={288}
          height={288}
          loading="lazy"
          decoding="async"
          draggable={false}
          ref={(el) => {
            if (el?.complete && el.naturalWidth) el.dataset.loaded = "1";
          }}
          onLoad={(e) => {
            e.currentTarget.dataset.loaded = "1";
          }}
          className="h-full w-full object-cover opacity-0 transition-opacity duration-500 data-[loaded]:opacity-100"
        />
      )}
    </span>
  );
}

/** Thumbnail rendered client-side from the option's layer plan, once the tile nears the viewport. */
function CropThumb({ config, slot, color, eng = ENG }: { config: AvatarConfig; slot: EditorSlotId; color?: string; eng?: RasterEngine }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const g = config.gender;
  const layers = useMemo(
    () =>
      eng.composeRaster(config, DEFAULTS[g], "bust").layers.map((l) => ({
        ...l,
        src: rasterTier(l.src, "md"),
      })),
    [config, g, eng],
  );
  useEffect(() => {
    if (!near) return;
    let live = true;
    cropThumb(layers, regionOf(slot, g)).then((u) => live && u && setUrl(u));
    return () => {
      live = false;
    };
  }, [near, layers, slot, g]);
  return (
    <span ref={box} className="absolute inset-0" data-thumb="crop">
      <Thumb src={url} color={color} />
    </span>
  );
}

function Tile({
  active,
  onClick,
  label,
  children,
  swatch,
  onIntent,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
  swatch?: string;
  onIntent?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
      aria-pressed={active}
      aria-label={label}
      data-option
      className={`group flex min-h-11 w-full min-w-11 flex-col items-center gap-1 rounded-2xl border p-1 transition-all duration-300 [contain-intrinsic-size:80px_104px] [content-visibility:auto] active:scale-95 ${
        active
          ? "border-ivory/70 bg-ivory/[0.07]"
          : "border-ivory/[0.07] bg-ivory/[0.02] hover:border-ivory/25"
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[radial-gradient(70%_70%_at_50%_30%,#2a2a2e,#141416)]">
        {children}
        {swatch && (
          <span
            aria-hidden
            className="absolute bottom-1 right-1 size-3.5 rounded-full ring-1 ring-ivory/40"
            style={{ background: swatch }}
          />
        )}
      </div>
      <span
        className={`w-full truncate px-0.5 text-center text-[11px] font-medium ${active ? "text-ivory" : "text-ivory-dim"}`}
      >
        {label}
      </span>
    </button>
  );
}

/** One slot of the editor model: working options as thumbnails; planned ones apart (dev) or only counted (public). */
function SlotPanel({
  tab,
  g,
  dev,
  hidden,
  onPick,
  onIntent,
  eng = ENG,
}: {
  tab: Tab;
  g: Gender;
  dev: boolean;
  hidden: boolean;
  eng?: RasterEngine;
  onPick: (slot: EditorSlotId, o: EditorOption) => void;
  onIntent: (slot: EditorSlotId, o: EditorOption) => void;
}) {
  const { slot } = tab;
  return (
    <div
      hidden={hidden}
      role="tabpanel"
      aria-label={`${TAB_LABEL[slot.id]} options`}
      data-slot={slot.id}
      className="card flex flex-col gap-4 p-4 md:p-6"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-ivory">
          <span className="text-mute">{tab.sectionLabel} · </span>
          {slot.label}
        </h3>
        {slot.working.length > 0 && (
          <span className="text-[11px] text-mute">{slot.working.length} illustrated</span>
        )}
      </div>
      {slot.working.length > 0 && (
        <div className="grid grid-cols-3 gap-2 min-[380px]:grid-cols-4 md:grid-cols-5" data-testid="working-options">
          {slot.working.map((o) => {
            const [k, v] = o.thumbnail ? [o.thumbnail.slice(0, o.thumbnail.indexOf(":")), o.thumbnail.slice(o.thumbnail.indexOf(":") + 1)] : [];
            const t = k ? ENG.rasterThumb(g, k as keyof AvatarConfig, v as string) : undefined;
            return (
              <Tile
                key={o.id}
                active={o.selected}
                label={o.label}
                swatch={o.swatch}
                onClick={() => onPick(slot.id, o)}
                onIntent={() => onIntent(slot.id, o)}
              >
                {t ? (
                  <Thumb src={t.src} color={t.color} />
                ) : (
                  <CropThumb
                    config={applyEditorOption(cropBase(g), slot.id, o.id)}
                    slot={slot.id}
                    color={o.swatch}
                    eng={eng}
                  />
                )}
              </Tile>
            );
          })}
        </div>
      )}
      {slot.fixed && (dev || slot.working.length === 0) && (
        <p className="text-[12px] text-ivory-dim" data-testid="fixed-option">
          Only illustrated look so far: <span className="text-ivory">{slot.fixed.label}</span>
        </p>
      )}
      {slot.planned.length > 0 &&
        (dev ? (
          <details className="group rounded-2xl border border-ivory/[0.07] p-3" data-testid="planned-group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-ivory-dim">
              Coming with new art ({slot.planned.length})
              <span className="text-mute group-open:hidden">+</span>
            </summary>
            <ul className="mt-2 flex flex-col gap-1.5">
              {slot.planned.map((o) => (
                <li key={o.id} className="flex items-start gap-2 text-[11px]">
                  <button
                    disabled
                    aria-disabled
                    data-planned
                    title={o.reason}
                    className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-ivory/10 px-2.5 text-ivory-dim opacity-60"
                  >
                    {o.swatch && <span className="size-3 rounded-full" style={{ background: o.swatch }} />}
                    {o.label}
                  </button>
                  <span className="break-all pt-1 font-mono text-[10px] leading-snug text-mute">
                    {o.availability} · {o.requires.join(", ") || o.reason}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="text-[12px] text-mute" data-testid="planned-count">
            {slot.planned.length} more {slot.planned.length === 1 ? "option is" : "options are"} coming with new art.
          </p>
        ))}
    </div>
  );
}

/* ─────────────── main ─────────────── */

/**
 * EVOLV avatar studio (V4): every control is driven by the engine's editor model (editorModel): a slot offers only
 * the options that visibly change the illustrated stage; the rest is listed apart as "coming with new art" (dev)
 * or only counted (public).
 */
export function Customizer() {
  const [cfg, setCfg] = useState<AvatarConfig>(DEFAULTS.m);
  const [past, setPast] = useState<AvatarConfig[]>([]);
  const [slotId, setSlotId] = useState<EditorSlotId | null>(null);
  const [view, setView] = useState<EditorView>("bust");
  const [motion, setMotion] = useState(true);
  const [dev, setDev] = useState(false);
  // dev only: review "experimental" V5 heads / bodies on the stage (never in the public studio)
  const [lab, setLab] = useState(false);
  const eng = studioEngine(dev && lab);
  const [stagePx, setStagePx] = useState(0);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const [paste, setPaste] = useState(false);
  const [moving, setMoving] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const loaded = useRef(false);
  const figure = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const g = cfg.gender;
  const views = useMemo(() => eng.rasterHasView(g, "full"), [g, eng]);
  // Full body is framed only once a full master exists; until then the camera stays on the bust.
  const stageView: EditorView = view === "full" && !views ? "bust" : view;
  const model = useMemo(() => studioModel(cfg, stageView, eng), [cfg, stageView, eng]);
  const fullInfo = model.views.find((v) => v.view === "full");
  const look = useMemo(() => lookOf(cfg, model, eng), [cfg, model, eng]);
  const tabs = useMemo(() => tabsOf(model, dev), [model, dev]);
  const tab = tabs.find((t) => t.slot.id === slotId) ?? tabs[0];

  // Panels already opened stay mounted (hidden): a thumbnail <img> is created, fetched and decoded once per session
  // (re-creating them made Chromium decode them again each time, growing its decoded-image cache). The other base's
  // panels stay mounted too, drawn from the state they had when the user left that base (`kept`).
  type Snap = { tabs: Tab[] };
  const live = useMemo<Snap>(() => ({ tabs }), [tabs]);
  const [visited, setVisited] = useState<string[]>([]);
  const [kept, setKept] = useState<Partial<Record<Gender, Snap>>>({});
  const [last, setLast] = useState({ g, live });
  if (last.live !== live || last.g !== g) {
    if (last.g !== g) setKept((k) => ({ ...k, [last.g]: last.live }));
    setLast({ g, live });
  }
  const openKey = tab ? `${g}:${tab.slot.id}` : "";
  if (openKey && !visited.includes(openKey)) setVisited((v) => [...v, openKey]);

  const rasterView = stageView === "full" ? "full" : "bust";
  const target = eng.rasterFrame(stageView, g);
  const raster = useMemo(
    () => eng.composeRaster(look, DEFAULTS[look.gender], rasterView),
    [look, rasterView, eng],
  );
  // Resolution tier: the smallest image that still covers the stage at this device pixel ratio and framing.
  const tier = stagePx ? chooseTier(stagePx, Number(target.split(" ")[2]), raster.canvas.w) : "full";
  const tiered = useMemo(
    () => ({ ...raster, layers: raster.layers.map((l) => ({ ...l, src: rasterTier(l.src, tier) })) }),
    [raster, tier],
  );
  // The stage keeps the previous layers until the new ones are decoded (off the main thread): a swap never paints
  // a blank layer. Nothing is drawn (or fetched) until the stage has measured itself.
  const [shown, setShown] = useState({ g, raster: { ...tiered, layers: [] as typeof tiered.layers } });
  useEffect(() => {
    if (!stagePx) return;
    let alive = true;
    Promise.all(tiered.layers.map((l) => decode(l.src))).then(() => alive && setShown({ g, raster: tiered }));
    return () => {
      alive = false;
    };
  }, [tiered, g, stagePx]);
  const stageRaster = shown.g === g || !stagePx ? shown.raster : tiered;

  // Prefetch (network only) the working options of the open slot once the main thread is idle.
  useEffect(() => {
    if (!stagePx || !tab) return;
    const sl = tab.slot;
    return whenIdle(() => {
      for (const o of sl.working)
        for (const l of eng.composeRaster(applyEditorOption(look, sl.id, o.id), DEFAULTS[g], rasterView).layers)
          prefetch(rasterTier(l.src, tier));
    });
  }, [tab, look, g, tier, stagePx, rasterView, eng]);
  const intent = useCallback(
    (slot: EditorSlotId, o: EditorOption) => {
      for (const l of eng.composeRaster(applyEditorOption(look, slot, o.id), DEFAULTS[g], rasterView).layers)
        void decode(rasterTier(l.src, tier));
    },
    [look, g, rasterView, tier, eng],
  );

  // stage size in device pixels (drives the resolution tier)
  useEffect(() => {
    const el = figure.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStagePx(Math.round(e.contentRect.width * window.devicePixelRatio)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Restore the saved avatar after hydration (server always renders the default).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    let isDev = q.get("studio") === "dev";
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const r = fromJSON(raw);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from storage after hydration
        if ("config" in r) setCfg(r.config);
      }
      if (q.get("studio") === "dev") localStorage.setItem(STUDIO_KEY, "dev");
      else if (q.get("studio") === "public") localStorage.removeItem(STUDIO_KEY);
      isDev = localStorage.getItem(STUDIO_KEY) === "dev";
    } catch {
      /* storage unavailable (private mode): stay on defaults */
    }
    setDev(isDev);
    loaded.current = true;
  }, []);

  // Autosave (debounced).
  useEffect(() => {
    if (!loaded.current) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, toJSON(cfg));
      } catch {
        /* ignore quota / private mode */
      }
    }, 250);
    return () => clearTimeout(t);
  }, [cfg]);

  // Camera move between framings: the final viewBox is set at once, then a compositor-only CSS transform animates
  // from the previous framing to identity.
  const prevBox = useRef(target);
  useLayoutEffect(() => {
    const cam = camera.current;
    if (!cam || prevBox.current === target) return;
    const from = prevBox.current;
    prevBox.current = target;
    if (prefersReducedMotion()) return;
    const { width: W, height: H } = cam.getBoundingClientRect();
    const [ax, ay, aw, ah] = from.split(" ").map(Number);
    const [bx, by, bw, bh] = target.split(" ").map(Number);
    const sA = Math.min(W / aw, H / ah);
    const sB = Math.min(W / bw, H / bh);
    const tw = gsap.fromTo(
      cam,
      { x: (bx + bw / 2 - (ax + aw / 2)) * sA, y: (by + bh / 2 - (ay + ah / 2)) * sA, scale: sA / sB, transformOrigin: "50% 50%" },
      {
        x: 0,
        y: 0,
        scale: 1,
        duration: 0.9,
        ease: "expo.inOut",
        onStart: () => setMoving(true),
        onComplete: () => {
          gsap.set(cam, { clearProps: "transform" });
          setMoving(false);
        },
      },
    );
    return () => {
      tw.kill();
      gsap.set(cam, { clearProps: "transform" });
    };
  }, [target]);

  // Soft settle when the look changes.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!figure.current || prefersReducedMotion()) return;
    gsap.fromTo(figure.current, { opacity: 0.82, scale: 0.992 }, { opacity: 1, scale: 1, duration: 0.45, ease: "power2.out", overwrite: true });
  }, [look]);

  /** Every change goes through here (undo history). */
  const commit = useCallback(
    (next: AvatarConfig) => {
      if (toJSON(next) === toJSON(cfg)) return;
      setPast((p) => [...p.slice(-(UNDO_DEPTH - 1)), cfg]);
      setCfg(next);
    },
    [cfg],
  );
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setCfg(prev);
  };

  const pick = useCallback(
    (slot: EditorSlotId, o: EditorOption) => {
      if (!o.selectable) return;
      if (o.selected && slot !== "accessories") return;
      commit(applyEditorOption(cfg, slot, o.id));
    },
    [cfg, commit],
  );

  const pickTab = (t: Tab) => {
    setSlotId(t.slot.id);
    setView(SECTION_VIEW[t.section]);
  };

  const pickGender = (v: Gender) => {
    if (v === g) return;
    commit(switchGender(cfg, v));
  };

  const flash = (tone: "ok" | "warn" | "err", text: string) => setNote({ tone, text });

  /** Random look among the working options of the model (one per slot). */
  const randomize = () => {
    let next = eng.masterLook(cfg, DEFAULTS[g]);
    for (const s of model.sections)
      for (const sl of s.slots)
        if (sl.kind !== "multi" && sl.working.length > 1) {
          const o = sl.working[Math.floor(Math.random() * sl.working.length)];
          next = applyEditorOption(next, sl.id, o.id);
        }
    commit(next);
  };

  const doExport = () => {
    const blob = new Blob([toJSON(cfg)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "evolv-avatar.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash("ok", "Exported evolv-avatar.json");
  };

  const applyImport = (text: string) => {
    const r = fromJSON(text);
    if ("error" in r) return flash("err", r.error);
    commit(r.config);
    flash(
      r.warnings.length ? "warn" : "ok",
      r.warnings.length ? `Imported with ${r.warnings.length} fix(es): ${r.warnings.slice(0, 2).join("; ")}` : "Avatar imported",
    );
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 64_000) return flash("err", "File too large for an avatar JSON");
    applyImport(await f.text());
  };

  // config values the stage cannot draw (dev note): the user's choice differs from what the look shows
  const notDrawn = model.sections.flatMap((s) =>
    s.slots.filter((sl) => sl.kind !== "multi" && sl.id !== "preset" && sl.inView && String(cfg[sl.id as keyof AvatarConfig]) !== String(look[sl.id as keyof AvatarConfig])).map((sl) => sl.label.toLowerCase()),
  );
  const blinkOn = !!stageRaster.blink;

  return (
    <div
      data-testid="avatar-studio"
      data-editor="v4"
      className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-6"
    >
      {/* ── stage ── */}
      <div className="lg:sticky lg:top-6 lg:self-start">
        <div className="mb-3 flex items-center justify-between gap-2">
          <Segmented
            label="Base"
            value={g}
            onChange={pickGender}
            items={[
              ["m", "Male"],
              ["f", "Female"],
            ]}
          />
          <Segmented
            label="Camera"
            value={stageView}
            onChange={setView}
            disabled={model.views.filter((v) => !v.available).map((v) => v.view)}
            why={fullInfo && !fullInfo.available ? `Needs a full-body master (${fullInfo.requires.join(", ")})` : undefined}
            items={model.views.map((v) => [v.view, VIEW_LABEL[v.view]])}
          />
        </div>
        <div className="card relative aspect-[4/5] overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(55%_50%_at_50%_38%,rgba(200,162,122,0.16),transparent_72%)]" />
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,rgba(243,238,229,0.05),transparent)]" />
          <div ref={figure} className="absolute inset-0">
            <div ref={camera} className="absolute inset-0 will-change-transform">
              <RasterAvatar
                layers={stageRaster.layers}
                canvas={stageRaster.canvas}
                viewBox={target}
                animate={motion && !moving}
                className="h-full w-full"
                title={`${g === "m" ? "Male" : "Female"} illustrated avatar, ${stageView} view`}
                overflowVisible
                blink={stageRaster.blink && { ...stageRaster.blink, src: rasterTier(stageRaster.blink.src, tier) }}
              />
            </div>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-mute">Illustrated</span>
          <button
            onClick={() => setMotion((m) => !m)}
            aria-pressed={motion}
            className="min-h-11 shrink-0 rounded-full bg-ivory/[0.04] px-3 text-[11px] font-medium text-ivory-dim ring-1 ring-ivory/10 transition active:scale-95"
          >
            {motion ? "Idle motion on" : "Idle motion off"}
          </button>
        </div>

        <div className="mt-2 flex flex-col gap-1 text-[11px] leading-relaxed text-mute" data-testid="render-note">
          <p>
            AI-illustrated · {VIEW_LABEL[stageView].toLowerCase()} · front view. {model.counts.working} illustrated
            options for this base; more arrive with new art. No 360° turn: side and back views are not drawn.
          </p>
          {fullInfo && !fullInfo.available && (
            <p data-testid="view-note">
              Full body is off until a full-body master exists ({fullInfo.requires.join(", ")}).
            </p>
          )}
          {dev && notDrawn.length > 0 && (
            <p>
              Not illustrated yet, shown as the master: <span className="text-ember">{[...new Set(notDrawn)].join(", ")}</span>.
            </p>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <button onClick={undo} disabled={!past.length} className="btn-chip min-h-11 disabled:opacity-35">
            Undo
          </button>
          <button onClick={randomize} className="btn-chip min-h-11">
            Randomize
          </button>
          <button
            onClick={() => (commit(eng.masterLook(DEFAULTS[g], DEFAULTS[g])), flash("ok", "Reset to default"))}
            className="btn-chip min-h-11"
          >
            Reset
          </button>
          <button onClick={doExport} className="btn-chip min-h-11">
            Export
          </button>
          <button onClick={() => fileInput.current?.click()} className="btn-chip min-h-11">
            Import
          </button>
          <button onClick={() => setPaste((p) => !p)} className="btn-chip min-h-11">
            {paste ? "Close" : "Paste JSON"}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={onFile}
            data-testid="import-file"
          />
        </div>
        <p
          role="status"
          aria-live="polite"
          className={`mt-2 text-[12px] ${note ? (note.tone === "err" ? "text-[#e08a7a]" : note.tone === "warn" ? "text-ember" : "text-ivory-dim") : "text-mute"}`}
        >
          {note?.text ?? "Saved automatically on this device."}
        </p>
        {paste && (
          <div className="mt-2 flex flex-col gap-2">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder='{"schema":"evolv.avatar","version":1,"avatar":{…}}'
              aria-label="Avatar JSON"
              className="w-full rounded-2xl border border-ivory/10 bg-coal p-3 font-mono text-[11px] text-ivory outline-none focus:border-ivory/30"
            />
            <button onClick={() => applyImport(pasteText)} className="btn-chip min-h-11 self-end px-5">
              Apply JSON
            </button>
          </div>
        )}
      </div>

      {/* ── controls (editor model) ── */}
      <div className="flex min-w-0 flex-col gap-4">
        <div
          className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0"
          role="tablist"
          aria-label="Customisation"
        >
          {tabs.map((t, i) => (
            <span key={t.slot.id} className="flex shrink-0 items-center gap-2">
              {(i === 0 || tabs[i - 1].section !== t.section) && tabs.length > 3 && (
                <span aria-hidden className="pl-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mute">
                  {t.sectionLabel}
                </span>
              )}
              <button
                role="tab"
                aria-selected={t.slot.id === tab?.slot.id}
                onClick={() => pickTab(t)}
                className={`min-h-11 shrink-0 rounded-full border px-4 text-[13px] font-semibold transition-all duration-300 ${
                  t.slot.id === tab?.slot.id
                    ? "border-ivory/50 bg-ivory text-ink"
                    : t.slot.working.length
                      ? "border-ivory/[0.08] bg-ivory/[0.02] text-ivory-dim hover:text-ivory"
                      : "border-dashed border-ivory/[0.08] text-mute"
                }`}
              >
                {TAB_LABEL[t.slot.id]}
              </button>
            </span>
          ))}
        </div>

        {(["m", "f"] as Gender[]).flatMap((pg) => {
          const snap = pg === g ? live : kept[pg];
          if (!snap) return [];
          return snap.tabs
            .filter((t) => visited.includes(`${pg}:${t.slot.id}`) || (pg === g && t.slot.id === tab?.slot.id))
            .map((t) => (
              <SlotPanel
                key={`${pg}:${t.slot.id}`}
                tab={t}
                g={pg}
                dev={dev}
                hidden={pg !== g || t.slot.id !== tab?.slot.id}
                onPick={pick}
                onIntent={intent}
                eng={eng}
              />
            ));
        })}
        {!tab && (
          <div className="card p-5 text-[13px] text-ivory-dim" data-testid="no-options">
            This base has no illustrated options to choose yet: what you see is its master illustration. New looks
            appear here as soon as their artwork passes review ({model.counts.planned} are planned).
          </div>
        )}

        {dev && (
          <label className="card flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 text-[13px] text-ivory-dim md:px-5" data-testid="v5-lab">
            <input type="checkbox" checked={lab} onChange={(e) => setLab(e.target.checked)} className="size-4 accent-[#C8A27A]" />
            <span>
              <span className="font-semibold text-ivory">V5 lab (experimental)</span> — also draw V5 heads and bodies still
              marked experimental ({v5DataCount(g).heads} heads, {v5DataCount(g).bodies} bodies in the manifest). Dev review only.
            </span>
          </label>
        )}
        {dev && (
          <details className="card group p-4 text-[13px] text-ivory-dim md:p-5" data-testid="engine-status">
            <summary className="flex min-h-11 cursor-pointer list-none items-center font-semibold text-ivory">
              Engine status <span className="ml-1 text-mute group-open:hidden">+</span>
            </summary>
            <p className="mt-3">
              Editor model ({model.view} view, face edited by {model.faceModel}): {model.counts.working} working,{" "}
              {model.counts.fixed} fixed, {model.counts.planned} planned options.
            </p>
            <p className="mt-2">
              Eye colours:{" "}
              {hasDerivedEyes(g)
                ? "derived iris layers loaded (colour.ts DERIVED_COLOUR_LAYERS)."
                : "no derived iris layers in the manifest for this base."}
            </p>
            <p className="mt-2" data-testid="v5-status">
              V5 (head + body):{" "}
              {!raster.v5
                ? `no V5 bodies in the ${rasterView} view${lab ? "" : " with status ok"}: V4 composition.`
                : raster.v5.active
                  ? `active — head ${raster.v5.head}, body ${raster.v5.body}.`
                  : `not active (missing: ${raster.v5.unmet.join(", ")}): V4 composition.`}
            </p>
            <p className="mt-2">
              Idle motion: breathing is a rigid lift of the whole figure (no scaling). Blink:{" "}
              {blinkOn ? "on (eyes-closed overlay of this look)." : "off — no eyes-closed overlay exists for this look yet."}{" "}
              Head sway needs a separate head layer (planned). No 360° turn.
            </p>
          </details>
        )}
      </div>
    </div>
  );
}
