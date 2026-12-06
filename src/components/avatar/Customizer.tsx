"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { gsap, prefersReducedMotion } from "@/lib/gsap";
import {
  ACCESSORIES,
  BEARDS,
  BOTTOMS,
  BROW_SHAPES,
  BUILDS,
  CLIPS,
  DEFAULTS,
  EAR_SHAPES,
  EXPRESSIONS,
  EYE_COLORS,
  EYE_SHAPES,
  FACE_SHAPES,
  GARMENT_COLORS,
  HAIR_COLORS,
  HAIR_STYLES,
  LIP_SHAPES,
  NOSE_SHAPES,
  SHOES,
  SKIN_TONES,
  TOPS,
  PUBLIC_KEYS,
  RASTER_PARTS,
  chooseTier,
  composeRaster,
  forGender,
  frame,
  fromJSON,
  masterLook,
  optLabel,
  publicLook,
  publicOptions,
  randomPublic,
  randomize,
  rasterFrame,
  rasterHas,
  rasterOptionSources,
  rasterPlan,
  rasterThumb,
  rasterTier,
  sanitize,
  switchGender,
  toJSON,
  toSvgString,
  type AvatarConfig,
  type Gender,
  type Opt,
  type Swatch,
  type ViewId,
  rasterHasView,
} from "@/avatar-engine";
import { AvatarSvg } from "./AvatarSvg";
import { RasterAvatar } from "./RasterAvatar";
import { decode, prefetch, whenIdle } from "./rasterCache";

export const STORAGE_KEY = "evolv.avatar.v1";
const RENDER_KEY = "evolv.avatar.render";
/** "dev" = internal studio (Vector renderer, every option, QA-flagged parts). Set with ?studio=dev, cleared with ?studio=public. */
const STUDIO_KEY = "evolv.avatar.studio";
type RenderMode = "illustrated" | "vector";

const SLOT_LABEL: Partial<Record<Key, string>> = {
  skin: "skin tone",
  face: "face shape",
  ears: "ears",
  eyes: "eye shape",
  eyeColor: "eye colour",
  brows: "brows",
  nose: "nose",
  lips: "lips",
  hair: "hairstyle",
  hairColor: "hair colour",
  beard: "facial hair",
  top: "top",
  topColor: "top colour",
  expression: "expression",
  accessories: "accessories",
};

type Key = keyof AvatarConfig;
type Section =
  | {
      kind: "options";
      title: string;
      key: Key;
      list: Opt[];
      view: ViewId;
      patch?: Partial<AvatarConfig>;
    }
  | { kind: "colors"; title: string; key: Key; list: Swatch[] }
  | {
      kind: "multi";
      title: string;
      key: "accessories";
      list: Opt[];
      view: ViewId;
    };
type Category = {
  id: string;
  label: string;
  view: ViewId;
  sections: (g: Gender) => Section[];
  only?: Gender;
};
/** What an options panel is drawn from: the live state for the current base, a frozen copy for the other. */
type PanelState = {
  g: Gender;
  cfg: AvatarConfig;
  look: AvatarConfig;
  thumbCfg: AvatarConfig;
};

const CATEGORIES: Category[] = [
  {
    id: "body",
    label: "Body",
    view: "full",
    sections: () => [
      {
        kind: "options",
        title: "Build",
        key: "build",
        list: BUILDS,
        view: "full",
      },
      { kind: "colors", title: "Skin tone", key: "skin", list: SKIN_TONES },
    ],
  },
  {
    id: "face",
    label: "Face",
    view: "face",
    sections: () => [
      {
        kind: "options",
        title: "Face shape",
        key: "face",
        list: FACE_SHAPES,
        view: "face",
        patch: { beard: "none" },
      },
      {
        kind: "options",
        title: "Ears",
        key: "ears",
        list: EAR_SHAPES,
        view: "face",
        patch: { hair: "buzz" },
      },
      {
        kind: "options",
        title: "Nose",
        key: "nose",
        list: NOSE_SHAPES,
        view: "face",
      },
      {
        kind: "options",
        title: "Lips",
        key: "lips",
        list: LIP_SHAPES,
        view: "face",
        patch: { beard: "none" },
      },
      {
        kind: "options",
        title: "Expression",
        key: "expression",
        list: EXPRESSIONS,
        view: "face",
      },
    ],
  },
  {
    id: "eyes",
    label: "Eyes",
    view: "face",
    sections: () => [
      {
        kind: "options",
        title: "Eye shape",
        key: "eyes",
        list: EYE_SHAPES,
        view: "face",
      },
      {
        kind: "colors",
        title: "Eye colour",
        key: "eyeColor",
        list: EYE_COLORS,
      },
      {
        kind: "options",
        title: "Brows",
        key: "brows",
        list: BROW_SHAPES,
        view: "face",
      },
    ],
  },
  {
    id: "hair",
    label: "Hair",
    view: "bust",
    sections: (g) => [
      {
        kind: "options",
        title: "Hairstyle",
        key: "hair",
        list: forGender(HAIR_STYLES, g),
        view: "bust",
        patch: { beard: "none", accessories: [] },
      },
      {
        kind: "colors",
        title: "Hair colour",
        key: "hairColor",
        list: HAIR_COLORS,
      },
    ],
  },
  {
    id: "beard",
    label: "Beard",
    view: "face",
    only: "m",
    sections: () => [
      {
        kind: "options",
        title: "Facial hair",
        key: "beard",
        list: BEARDS,
        view: "face",
      },
    ],
  },
  {
    id: "top",
    label: "Top",
    view: "bust",
    sections: (g) => [
      {
        kind: "options",
        title: "Top",
        key: "top",
        list: forGender(TOPS, g),
        view: "bust",
        patch: { accessories: [] },
      },
      {
        kind: "colors",
        title: "Top colour",
        key: "topColor",
        list: GARMENT_COLORS,
      },
    ],
  },
  {
    id: "bottom",
    label: "Bottom",
    view: "full",
    sections: (g) => [
      {
        kind: "options",
        title: "Bottom",
        key: "bottom",
        list: forGender(BOTTOMS, g),
        view: "full",
      },
      {
        kind: "colors",
        title: "Bottom colour",
        key: "bottomColor",
        list: GARMENT_COLORS,
      },
    ],
  },
  {
    id: "shoes",
    label: "Shoes",
    view: "full",
    sections: (g) => [
      {
        kind: "options",
        title: "Shoes",
        key: "shoes",
        list: forGender(SHOES, g),
        view: "full",
      },
      {
        kind: "colors",
        title: "Shoe colour",
        key: "shoesColor",
        list: GARMENT_COLORS,
      },
    ],
  },
  {
    id: "extras",
    label: "Extras",
    view: "bust",
    sections: (g) => [
      {
        kind: "multi",
        title: "Accessories",
        key: "accessories",
        list: forGender(ACCESSORIES, g),
        view: "bust",
      },
    ],
  },
];

/* ─────────────── small building blocks ─────────────── */

function Segmented<T extends string>({
  value,
  onChange,
  items,
  label,
  disabled = [],
}: {
  value: T;
  onChange: (v: T) => void;
  items: [T, string][];
  label: string;
  disabled?: T[];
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
          title={disabled.includes(v) ? "Not illustrated yet" : undefined}
          onClick={() => onChange(v)}
          className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors duration-300 disabled:cursor-not-allowed disabled:opacity-35 ${value === v ? "bg-ivory text-ink" : "text-ivory-dim hover:text-ivory"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function Swatches({
  list,
  value,
  onChange,
  label,
}: {
  list: Swatch[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const custom = !list.some((s) => s.hex.toLowerCase() === value.toLowerCase());
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex flex-wrap items-center gap-2.5"
    >
      {list.map((s) => {
        const active = s.hex.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={s.id}
            role="radio"
            aria-checked={active}
            aria-label={s.label}
            title={s.label}
            onClick={() => onChange(s.hex)}
            className={`size-9 rounded-full transition-transform duration-300 active:scale-90 md:size-10 ${active ? "ring-2 ring-ivory ring-offset-[3px] ring-offset-coal" : "ring-1 ring-ivory/10"}`}
            style={{
              background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,.32), transparent 48%), ${s.hex}`,
            }}
          />
        );
      })}
      <label
        className={`relative grid size-9 cursor-pointer place-items-center rounded-full md:size-10 ${custom ? "ring-2 ring-ivory ring-offset-[3px] ring-offset-coal" : "ring-1 ring-ivory/20"}`}
        style={{
          background: custom
            ? value
            : "conic-gradient(from 0deg, #d24b4b, #d2b24b, #5fd24b, #4bc6d2, #5a4bd2, #d24bb0, #d24b4b)",
        }}
        title="Custom colour"
      >
        <span className="sr-only">Custom {label.toLowerCase()}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

function Tile({
  active,
  onClick,
  label,
  children,
  badge,
  qa,
  onIntent,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
  badge?: boolean;
  /** dev studio: QA failures of the part behind this option */
  qa?: string;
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
      // tiles scrolled out of their row skip style, layout and paint
      className={`group flex w-[84px] shrink-0 flex-col [contain-intrinsic-size:84px_112px] [content-visibility:auto] md:[contain-intrinsic-size:92px_120px] items-center gap-1.5 rounded-2xl border p-1.5 transition-all duration-300 active:scale-95 md:w-[92px] ${
        active
          ? "border-ivory/70 bg-ivory/[0.07]"
          : "border-ivory/[0.07] bg-ivory/[0.02] hover:border-ivory/25"
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[radial-gradient(70%_70%_at_50%_30%,#2a2a2e,#141416)]">
        {children}
        {badge && (
          <span
            title="Illustrated"
            className="absolute right-1 top-1 rounded-full bg-ember/90 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-ink"
          >
            Art
          </span>
        )}
        {qa && (
          <span
            title={`Needs correction: ${qa}`}
            className="absolute left-1 top-1 rounded-full bg-[#e08a7a] px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-ink"
          >
            QA
          </span>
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

/**
 * Static thumbnail of an illustrated option (288 px WebP generated from the assets by build_parts.py).
 * Native lazy loading (only tiles near the viewport fetch), placeholder = the image's average colour,
 * fade-in once decoded. One <img> per tile: no SVG nodes.
 */
function RasterThumb({ src, color }: { src: string; color: string }) {
  return (
    <span
      className="absolute inset-0"
      style={{
        background: `radial-gradient(60% 60% at 50% 40%, ${color}55, transparent 78%)`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- static 288 px asset, lazy, no optimisation needed */}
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
    </span>
  );
}

/** Serialised vector thumbnails, shared across tiles and re-renders (dev studio only). */
const vectorThumbs = new Map<string, string>();

/**
 * Serialisation queue: a category opens with dozens of vector thumbnails, and serialising them all in one
 * pass blocked the main thread for 0.5–0.8 s. Jobs run in order, at most ~6 ms per frame.
 */
const thumbJobs: (() => void)[] = [];
let pumping = false;
function scheduleThumb(job: () => void) {
  thumbJobs.push(job);
  if (pumping) return;
  pumping = true;
  const pump = () => {
    const end = performance.now() + 6;
    while (thumbJobs.length && performance.now() < end) thumbJobs.shift()!();
    if (thumbJobs.length) requestAnimationFrame(() => setTimeout(pump, 0));
    else pumping = false;
  };
  requestAnimationFrame(() => setTimeout(pump, 0));
}

/**
 * Dev studio: a vector option rendered once to an SVG image (data URL) when the tile first nears the
 * viewport. The browser rasterises it like any image: one <img> node instead of a live SVG tree.
 */
function VectorThumb({
  config,
  viewBox,
}: {
  config: AvatarConfig;
  viewBox: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState(false);
  const key = `${viewBox}|${JSON.stringify(config)}`;
  const [made, setMade] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "160px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near || vectorThumbs.has(key)) return;
    let live = true;
    scheduleThumb(() => {
      if (!live) return;
      const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toSvgString(config, viewBox, { width: 192, height: 192, lod: "low" }))}`;
      vectorThumbs.set(key, url);
      if (vectorThumbs.size > 300)
        vectorThumbs.delete(vectorThumbs.keys().next().value as string);
      setMade({ key, url });
    });
    return () => {
      live = false;
    };
  }, [near, key, config, viewBox]);
  // cached → immediately; otherwise the last image stays until the new one is serialised (no blank flash)
  const src = near ? (vectorThumbs.get(key) ?? made?.url) : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- generated SVG data URL
    <img
      ref={ref}
      src={src}
      alt=""
      width={192}
      height={192}
      decoding="async"
      draggable={false}
      className="h-full w-full"
    />
  );
}

/** Square thumbnail framing around a named view. */
function thumbBox(view: ViewId, g: Gender): string {
  const [x, y, w, h] = frame(view, g).split(" ").map(Number);
  const s = Math.max(w, h * (view === "full" ? 0.62 : 1));
  const cy = view === "full" ? y + h * 0.42 : y + h / 2;
  const side = view === "full" ? s * 1.15 : s;
  return `${(x + w / 2 - side / 2).toFixed(1)} ${(cy - side / 2).toFixed(1)} ${side.toFixed(1)} ${side.toFixed(1)}`;
}

/* ─────────────── main ─────────────── */

/** EVOLV 2.5D avatar configurator: every option re-composes the vector rig (no pre-rendered images). */
export function Customizer() {
  const [cfg, setCfg] = useState<AvatarConfig>(DEFAULTS.m);
  const [catId, setCatId] = useState("body");
  const [view, setView] = useState<ViewId>("full");
  const [motion, setMotion] = useState(true);
  const [render, setRender] = useState<RenderMode>("illustrated");
  const [dev, setDev] = useState(false);
  const [stagePx, setStagePx] = useState(0);
  const [note, setNote] = useState<{
    tone: "ok" | "warn" | "err";
    text: string;
  } | null>(null);
  const [paste, setPaste] = useState(false);
  const [moving, setMoving] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const loaded = useRef(false);
  const stageSvg = useRef<SVGSVGElement>(null);
  const figure = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const g = cfg.gender;
  // Public studio: only the illustrated options that really work (master look + parts that passed QA).
  // Dev studio (?studio=dev): every option, the Vector renderer and QA-flagged parts.
  const sectionsOf = useCallback(
    (c: Category, gg: Gender = g): Section[] =>
      dev
        ? c.sections(gg)
        : c.sections(gg).flatMap((s) => {
            if (s.kind !== "options" || !PUBLIC_KEYS.includes(s.key)) return [];
            const vals = publicOptions(gg, s.key);
            const list = s.list.filter((o) => vals.includes(o.id));
            return list.length >= 2 ? [{ ...s, list }] : [];
          }),
    [dev, g],
  );
  const catsFor = useCallback(
    (gg: Gender) =>
      CATEGORIES.filter(
        (c) => (!c.only || c.only === gg) && sectionsOf(c, gg).length > 0,
      ),
    [sectionsOf],
  );
  const cats = useMemo(() => catsFor(g), [g, catsFor]);
  const cat: Category | undefined = cats.find((c) => c.id === catId) ?? cats[0];
  // The options panel renders as interruptible background work so the camera move stays smooth.
  const panelId = useDeferredValue(cat?.id);
  const panelCat = cats.find((c) => c.id === panelId) ?? cat;
  // Panels already opened stay mounted (hidden): a thumbnail <img> is created, fetched and decoded once per
  // session. Re-creating them on every tab switch made Chromium decode them again each time and its
  // decoded-image cache grew by ~0.16 MB per change without bound (measured over 1,000 changes).
  // Both bases keep their panels: switching Male/Female hides the other base's panels instead of unmounting
  // them, so switching back does not create (and decode) their thumbnails again. A hidden base's panels are
  // drawn from the state it had when the user left it (`kept`), so nothing in them changes while hidden.
  const [visited, setVisited] = useState<string[]>([]);
  const [kept, setKept] = useState<Partial<Record<Gender, PanelState>>>({});
  // Thumbnails follow the config one beat later: the big stage updates first, previews re-compose in the background.
  // Never the other base's config: right after a Male/Female switch the deferred value is still the old base,
  // and previews built from it would be serialised (dev) for nothing.
  const deferredCfg = useDeferredValue(cfg);
  const thumbCfg = deferredCfg.gender === cfg.gender ? deferredCfg : cfg;
  const illustrated = !dev || render === "illustrated";
  // What the illustrated stage shows: in the public studio, choices without a working illustration fall back to the master.
  const look = useMemo(
    () => (dev ? cfg : publicLook(cfg, DEFAULTS[cfg.gender])),
    [dev, cfg],
  );
  // When the base changes (Male/Female, an import, a restore), freeze the state the previous base's panels
  // were drawn from: they stay mounted and unchanged until the user comes back.
  const live = useMemo<PanelState>(
    () => ({ g, cfg, look, thumbCfg }),
    [g, cfg, look, thumbCfg],
  );
  const [lastLive, setLastLive] = useState(live);
  if (lastLive !== live) {
    if (lastLive.g !== g) setKept((k) => ({ ...k, [lastLive.g]: lastLive }));
    setLastLive(live);
  }
  // Full-body framing is illustrated only once a full master exists for this base (rasterHasView); until then
  // the illustrated stage stays on the bust.
  const hasFull = rasterHasView(g, "full");
  const stageView: ViewId =
    illustrated && view === "full" && !hasFull ? "bust" : view;
  const rasterView = stageView === "full" && hasFull ? "full" : "bust";
  const target = illustrated ? rasterFrame(stageView, g) : frame(view, g);
  const raster = useMemo(
    () => composeRaster(look, DEFAULTS[look.gender], rasterView),
    [look, rasterView],
  );
  // Resolution tier: the smallest image that still covers the stage at this device pixel ratio and framing.
  const tier = stagePx
    ? chooseTier(stagePx, Number(target.split(" ")[2]), raster.canvas.w)
    : "full";
  const tiered = useMemo(
    () => ({
      ...raster,
      layers: raster.layers.map((l) => ({
        ...l,
        src: rasterTier(l.src, tier),
      })),
    }),
    [raster, tier],
  );
  // The stage keeps showing the previous layers until the new ones are decoded (off the main thread), so a
  // swap never paints a blank layer and never decodes a 1024×1536 bitmap inside a frame.
  // Nothing is drawn (or fetched) until the stage has measured itself: the first image is already the right tier.
  const [shown, setShown] = useState({
    g,
    raster: { ...tiered, layers: [] as typeof tiered.layers },
  });
  useEffect(() => {
    if (!illustrated || !stagePx) return;
    let live = true;
    Promise.all(tiered.layers.map((l) => decode(l.src))).then(
      () => live && setShown({ g, raster: tiered }),
    );
    return () => {
      live = false;
    };
  }, [illustrated, tiered, g, stagePx]);
  // a gender switch (or a stale state after Vector mode) never shows the other base: draw the new one directly
  const stageRaster = shown.g === g || !stagePx ? shown.raster : tiered;
  // Prefetch (network only) the illustrated options of the category being browsed, once the main thread is idle.
  // Nothing else is preloaded: other categories load when opened, decoding starts on tile intent.
  const browsing = useMemo(
    () =>
      panelCat
        ? sectionsOf(panelCat).flatMap((s) =>
            s.kind === "options" ? [s.key] : [],
          )
        : [],
    [panelCat, sectionsOf],
  );
  useEffect(() => {
    if (!illustrated || !stagePx) return;
    return whenIdle(() => {
      for (const k of browsing)
        for (const src of rasterPlan(look, DEFAULTS[look.gender], k, rasterView)
          .soon)
          prefetch(rasterTier(src, tier));
    });
  }, [illustrated, browsing, look, tier, stagePx, rasterView]);
  // stage size in device pixels (drives the resolution tier)
  useEffect(() => {
    const el = figure.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setStagePx(Math.round(e.contentRect.width * window.devicePixelRatio)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Restore the saved avatar after hydration (server always renders the default).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const r = fromJSON(raw);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from storage after hydration
        if ("config" in r) setCfg(r.config);
      }
      const rm = localStorage.getItem(RENDER_KEY);
      if (rm === "vector" || rm === "illustrated") setRender(rm);
      const q = new URLSearchParams(window.location.search).get("studio");
      if (q === "dev") localStorage.setItem(STUDIO_KEY, "dev");
      else if (q === "public") localStorage.removeItem(STUDIO_KEY);
      setDev(localStorage.getItem(STUDIO_KEY) === "dev");
    } catch {
      /* storage unavailable (private mode): stay on defaults (public studio unless ?studio=dev) */
      setDev(
        new URLSearchParams(window.location.search).get("studio") === "dev",
      );
    }
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(RENDER_KEY, render);
    } catch {
      /* ignore */
    }
  }, [render]);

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

  // Camera move between framings. The final viewBox is set at once (one crisp repaint), then a
  // compositor-only CSS transform animates from the previous framing to identity: no per-frame SVG repaint.
  const renderKind: RenderMode = illustrated ? "illustrated" : "vector";
  const prevBox = useRef(target);
  const prevRender = useRef(renderKind);
  useLayoutEffect(() => {
    const cam = camera.current;
    if (!cam || prevBox.current === target) return;
    const from = prevBox.current;
    prevBox.current = target;
    // Raster and vector framings live in different coordinate spaces: switching renderer is a cut, not a zoom.
    const switched = prevRender.current !== renderKind;
    prevRender.current = renderKind;
    if (switched || prefersReducedMotion()) return;
    const { width: W, height: H } = cam.getBoundingClientRect();
    const [ax, ay, aw, ah] = from.split(" ").map(Number);
    const [bx, by, bw, bh] = target.split(" ").map(Number);
    const sA = Math.min(W / aw, H / ah);
    const sB = Math.min(W / bw, H / bh);
    const tw = gsap.fromTo(
      cam,
      {
        x: (bx + bw / 2 - (ax + aw / 2)) * sA,
        y: (by + bh / 2 - (ay + ah / 2)) * sA,
        scale: sA / sB,
        transformOrigin: "50% 50%",
      },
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
  }, [target, renderKind]);

  // Soft settle when the look changes.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!figure.current || prefersReducedMotion()) return;
    gsap.fromTo(
      figure.current,
      { opacity: 0.82, scale: 0.992 },
      {
        opacity: 1,
        scale: 1,
        duration: 0.45,
        ease: "power2.out",
        overwrite: true,
      },
    );
  }, [cfg]);

  const set = useCallback(
    <K extends Key>(k: K, v: AvatarConfig[K]) =>
      setCfg((c) => ({ ...c, [k]: v })),
    [],
  );

  // the panel being left stays mounted (see `visited`)
  const keepPanel = () => {
    if (panelCat)
      setVisited((v) =>
        v.includes(`${g}:${panelCat.id}`) ? v : [...v, `${g}:${panelCat.id}`],
      );
  };

  const pickCategory = (c: Category) => {
    keepPanel();
    setCatId(c.id);
    setView(c.view);
  };

  const pickGender = (v: Gender) => {
    if (v === g) return;
    keepPanel();
    setCfg((c) => switchGender(c, v));
  };

  const flash = (tone: "ok" | "warn" | "err", text: string) =>
    setNote({ tone, text });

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
    setCfg(r.config);
    flash(
      r.warnings.length ? "warn" : "ok",
      r.warnings.length
        ? `Imported with ${r.warnings.length} fix(es): ${r.warnings.slice(0, 2).join("; ")}`
        : "Avatar imported",
    );
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 64_000)
      return flash("err", "File too large for an avatar JSON");
    applyImport(await f.text());
  };

  // `ps` is the live state for the current base, or the frozen state of the other base's hidden panels.
  const renderSection = (s: Section, ps: PanelState) => {
    const { g, cfg, look, thumbCfg } = ps;
    if (s.kind === "colors") {
      return (
        <Swatches
          list={s.list}
          value={cfg[s.key] as string}
          onChange={(v) => set(s.key, v as never)}
          label={s.title}
        />
      );
    }
    const multi = s.kind === "multi";
    return (
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {s.list.map((o) => {
          const shownCfg = illustrated ? look : cfg;
          const active = multi
            ? cfg.accessories.includes(o.id)
            : shownCfg[s.key] === o.id;
          const preview: AvatarConfig = multi
            ? { ...thumbCfg, accessories: [o.id] }
            : sanitize({
                ...thumbCfg,
                ...(s.kind === "options" ? s.patch : {}),
                [s.key]: o.id,
              }).config;
          const onClick = () =>
            multi
              ? set(
                  "accessories",
                  active
                    ? cfg.accessories.filter((a) => a !== o.id)
                    : [...cfg.accessories, o.id],
                )
              : set(s.key, o.id as never);
          const tv = multi ? (o.id === "watch" ? "full" : "bust") : s.view;
          const thumb =
            illustrated && !multi ? rasterThumb(g, s.key, o.id) : undefined;
          const flagged =
            dev && !multi
              ? RASTER_PARTS.find(
                  (p) =>
                    p.gender === g &&
                    p.key === s.key &&
                    p.value === o.id &&
                    p.qa.status !== "ok",
                )
              : undefined;
          return (
            <Tile
              key={o.id}
              active={active}
              onClick={onClick}
              label={optLabel(o, g)}
              badge={
                dev &&
                illustrated &&
                !multi &&
                rasterHas(g, s.key, o.id, DEFAULTS[g])
              }
              qa={flagged?.qa.failures.join("; ")}
              onIntent={
                illustrated && !multi
                  ? () =>
                      rasterOptionSources(g, s.key, o.id).forEach(
                        (src) => void decode(rasterTier(src, tier)),
                      )
                  : undefined
              }
            >
              {thumb ? (
                <RasterThumb src={thumb.src} color={thumb.color} />
              ) : (
                <VectorThumb config={preview} viewBox={thumbBox(tv, g)} />
              )}
            </Tile>
          );
        })}
      </div>
    );
  };

  const ready = CLIPS.filter((c) => c.status === "ready");
  const planned = CLIPS.filter((c) => c.status === "planned");

  return (
    <div
      data-testid="avatar-studio"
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
            disabled={illustrated && !hasFull ? ["full"] : []}
            items={
              dev || hasFull
                ? [
                    ["face", "Face"],
                    ["bust", "Bust"],
                    ["full", "Full"],
                  ]
                : [
                    ["face", "Face"],
                    ["bust", "Bust"],
                  ]
            }
          />
        </div>
        <div className="card relative aspect-[4/5] overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(55%_50%_at_50%_38%,rgba(200,162,122,0.16),transparent_72%)]" />
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,rgba(243,238,229,0.05),transparent)]" />
          <div ref={figure} className="absolute inset-0">
            <div
              ref={camera}
              className="absolute inset-0 will-change-transform"
            >
              {illustrated ? (
                <RasterAvatar
                  layers={stageRaster.layers}
                  canvas={stageRaster.canvas}
                  viewBox={target}
                  animate={motion && !moving}
                  className="h-full w-full"
                  title={`${g === "m" ? "Male" : "Female"} illustrated avatar, ${stageView} view`}
                  overflowVisible
                  blink={
                    stageRaster.blink && {
                      ...stageRaster.blink,
                      src: rasterTier(stageRaster.blink.src, tier),
                    }
                  }
                />
              ) : (
                <AvatarSvg
                  svgRef={stageSvg}
                  config={cfg}
                  viewBox={target}
                  animate={motion && !moving}
                  className="h-full w-full"
                  title={`${g === "m" ? "Male" : "Female"} avatar, ${view} view`}
                  overflowVisible
                />
              )}
            </div>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {dev ? (
            <Segmented
              label="Renderer"
              value={render}
              onChange={setRender}
              items={[
                ["illustrated", "Illustrated"],
                ["vector", "Vector"],
              ]}
            />
          ) : (
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-mute">
              Illustrated
            </span>
          )}
          <button
            onClick={() => setMotion((m) => !m)}
            aria-pressed={motion}
            className="shrink-0 rounded-full bg-ivory/[0.04] px-3 py-1.5 text-[11px] font-medium text-ivory-dim ring-1 ring-ivory/10 transition active:scale-95"
          >
            {motion ? "Idle motion on" : "Idle motion off"}
          </button>
        </div>

        <div
          className="mt-2 text-[11px] leading-relaxed text-mute"
          data-testid="render-note"
        >
          {!dev ? (
            <p>
              {cats.length
                ? "AI-illustrated · bust · front view. More looks are being illustrated."
                : "AI-illustrated master · bust · front view. More illustrated looks are on the way."}
            </p>
          ) : illustrated ? (
            raster.missing.length ? (
              <p>
                AI-illustrated master · bust only. Not illustrated yet, shown as
                the master:{" "}
                <span className="text-ember">
                  {[
                    ...new Set(
                      raster.missing.map((m) => SLOT_LABEL[m.key] ?? m.key),
                    ),
                  ].join(", ")}
                </span>
                .{" "}
                <button
                  onClick={() =>
                    setCfg((c) => masterLook(c, DEFAULTS[c.gender]))
                  }
                  className="text-ivory-dim underline underline-offset-4 hover:text-ivory"
                >
                  Use master look
                </button>{" "}
                or switch to Vector to preview every option.
              </p>
            ) : (
              <p>
                AI-illustrated master · bust only · front view. Full body, blink
                and other options arrive with the next images.
              </p>
            )
          ) : (
            <p className="uppercase tracking-[0.14em]">
              2.5D vector prototype · front view only
            </p>
          )}
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2">
          <button
            onClick={() =>
              setCfg(dev ? randomize(g) : randomPublic(cfg, DEFAULTS[g]))
            }
            className="btn-chip"
          >
            Randomize
          </button>
          <button
            onClick={() => (
              setCfg(dev ? DEFAULTS[g] : masterLook(DEFAULTS[g], DEFAULTS[g])),
              flash("ok", "Reset to default")
            )}
            className="btn-chip"
          >
            Reset
          </button>
          <button onClick={doExport} className="btn-chip">
            Export
          </button>
          <button
            onClick={() => fileInput.current?.click()}
            className="btn-chip"
          >
            Import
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
        <div className="mt-2 flex items-center justify-between gap-3 text-[12px]">
          <p
            role="status"
            aria-live="polite"
            className={
              note
                ? note.tone === "err"
                  ? "text-[#e08a7a]"
                  : note.tone === "warn"
                    ? "text-ember"
                    : "text-ivory-dim"
                : "text-mute"
            }
          >
            {note?.text ?? "Saved automatically on this device."}
          </p>
          <button
            onClick={() => setPaste((p) => !p)}
            className="shrink-0 text-ivory-dim underline-offset-4 hover:text-ivory hover:underline"
          >
            {paste ? "Close" : "Paste JSON"}
          </button>
        </div>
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
            <button
              onClick={() => applyImport(pasteText)}
              className="btn-chip self-end px-5"
            >
              Apply JSON
            </button>
          </div>
        )}
      </div>

      {/* ── controls ── */}
      <div className="flex min-w-0 flex-col gap-4">
        <div
          className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0"
          role="tablist"
          aria-label="Customisation categories"
        >
          {cats.map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={c.id === cat?.id}
              onClick={() => pickCategory(c)}
              className={`shrink-0 rounded-full border px-4 py-2 text-[13px] font-semibold transition-all duration-300 ${
                c.id === cat?.id
                  ? "border-ivory/50 bg-ivory text-ink"
                  : "border-ivory/[0.08] bg-ivory/[0.02] text-ivory-dim hover:text-ivory"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {(["m", "f"] as Gender[]).flatMap((pg) => {
          // current base: live state; other base: the state it was left in (nothing kept yet → nothing drawn)
          const ps = pg === g ? live : kept[pg];
          if (!ps) return [];
          return catsFor(pg)
            .filter(
              (c) =>
                (pg === g && c.id === panelCat?.id) ||
                visited.includes(`${pg}:${c.id}`),
            )
            .map((c) => (
              <div
                key={`${pg}:${c.id}`}
                hidden={pg !== g || c.id !== panelCat?.id}
                className="card flex flex-col gap-6 p-4 md:p-6"
                role="tabpanel"
                aria-label={`${c.label} options`}
              >
                {sectionsOf(c, pg).map((s) => (
                  <section key={s.title}>
                    <h3 className="mb-3 text-[14px] font-semibold text-ivory">
                      {s.title}
                    </h3>
                    {renderSection(s, ps)}
                  </section>
                ))}
              </div>
            ));
        })}
        {!panelCat && (
          <div
            className="card p-5 text-[13px] text-ivory-dim"
            data-testid="no-options"
          >
            This base has no illustrated options yet. New looks appear here as
            soon as their artwork passes review.
          </div>
        )}

        {dev && (
          <details className="card group p-4 text-[13px] text-ivory-dim md:p-5">
            <summary className="cursor-pointer list-none font-semibold text-ivory">
              Engine status{" "}
              <span className="ml-1 text-mute group-open:hidden">+</span>
            </summary>
            <p className="mt-3">
              Live now: {ready.map((c) => c.label).join(", ")}. Planned (need
              new art): {planned.map((c) => c.label.toLowerCase()).join(", ")}.
            </p>
            <p className="mt-2">
              Every option re-composes layered vector parts on a shared rig — no
              image per combination. Side and back views are not drawn yet, so
              there is no 360° turn.
            </p>
          </details>
        )}
      </div>
    </div>
  );
}
