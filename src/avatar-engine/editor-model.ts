/**
 * Editor model (V4): what an avatar editor shows for a config and a view. Pure, framework-free, deterministic:
 * the app editor (React Native) and the web studio render the same model.
 *
 * Honesty rule: an option is offered as selectable-and-working ONLY when choosing it changes what is drawn in
 * that view — proven by diffing the composed raster plans (raster.ts composeRaster: layer ids, files, boxes, blink
 * overlay) plus the colour transform a colour hook declares (V4-B). Everything else is listed in `planned`, kept
 * apart from the working options, with the asset ids that would make it work (`requires`, AVATAR_ASSET_PRODUCTION_LIST.md).
 *
 *   editorModel(config, "bust")              → sections → slots → { working, fixed?, planned }
 *   applyEditorOption(config, slotId, optId) → next config (AvatarConfigV1 shape, sanitized)
 *   viewAvailability(gender)                 → face / bust / full and what each needs
 */
import { studioAccepted, studioLabel, studioOptions, studioSwatchOf, type Gender, type StudioOption, type StudioSlot } from "./catalog.ts";
import { DEFAULTS, sanitize, type AvatarConfig } from "./config.ts";
import { colourPlan, type ColourKey } from "./asset-schema.ts";
import { FACE_FEATURE_KEYS, FACE_PRESETS, headAssetId, isIndependent, presetOf, presetPatch, type FaceFeatureKey, type FeatureVerdict } from "./face-presets.ts";
import { createRasterEngine, type RasterEngine, type RasterResult, type RasterView } from "./raster.ts";
import { RASTER_MANIFEST } from "./raster-manifest.ts";

export * from "./face-presets.ts";

export type EditorView = "face" | "bust" | "full";
export type Availability = "illustrated" | "derivable" | "planned";
export type EditorSlotId = StudioSlot | "preset";
export type EditorSectionId = "face" | "hair" | "body" | "outfit" | "accessories";

/** Colour slots that can be derived at runtime (V4-B), and the transform a renderer applies. */
export type EditorColourSlot = "skin" | "hairColor" | "eyeColor";
export type ColourTransform = { key: EditorColourSlot; from: string; to: string; method: string; region?: string };
/**
 * V4-B hook: the transform the renderer will apply to draw `hex` for this look and view, or undefined when the
 * colour cannot be derived (then it needs a render). Only a declared transform makes a derived swatch "visual".
 */
export type ColourHook = (g: Gender, key: EditorColourSlot, hex: string, view: RasterView, config: AvatarConfig) => ColourTransform | undefined;

export type EditorOption = {
  id: string;
  label: string;
  availability: Availability;
  /** "visual": choosing it changes the drawn plan of this view (proven by diff); "none": it would change nothing */
  effect: "visual" | "none";
  /** offered as a working choice: visual AND storable by AvatarConfigV1 sanitize */
  selectable: boolean;
  selected: boolean;
  /** AvatarConfigV1 sanitize keeps this value today (declared V4 ids are not accepted until promoted) */
  accepted: boolean;
  /** config fields this option writes (accessories: the list after toggling it) */
  patch: Partial<AvatarConfig>;
  /** colour slots: the hex written */
  swatch?: string;
  /** manifest thumbnail key (`slot:value`), when a tile was generated */
  thumbnail?: string;
  /** asset / engine / verdict ids that would make it work (empty for working options) */
  requires: string[];
  /** why it is not working (planned) or why it changes nothing (e.g. covered by the hoodie) */
  reason?: string;
};

export type EditorSlot = {
  id: EditorSlotId;
  label: string;
  kind: "preset" | "single" | "swatch" | "multi";
  /** the slot is visible in the requested view; otherwise it was evaluated in `evaluatedIn` (or nowhere) */
  inView: boolean;
  evaluatedIn?: RasterView;
  /** per-feature fine-tuning: shown collapsed under the presets */
  advanced?: boolean;
  /** ids currently selected (preset: the matched preset, or none for a custom combination) */
  selected: string[];
  /** options that really change the picture: render these as the choices */
  working: EditorOption[];
  /** the one illustrated look when nothing else is (shown as fixed, not as a choice) */
  fixed?: EditorOption;
  /** everything else: render collapsed / separately, never mixed with `working` */
  planned: EditorOption[];
};

export type EditorSection = { id: EditorSectionId; label: string; slots: EditorSlot[] };
export type ViewAvailability = { view: EditorView; available: boolean; requires: string[] };

export type EditorModel = {
  gender: Gender;
  view: EditorView;
  viewAvailable: boolean;
  views: ViewAvailability[];
  /** how the face is edited: presets only, or presets + the features V4-B proved independent */
  faceModel: "presets" | "presets+features";
  sections: EditorSection[];
  counts: { working: number; fixed: number; planned: number };
};

export type EditorOptions = {
  engine?: RasterEngine;
  /** morphology the master stands for (default: config.ts DEFAULTS of the gender) */
  reference?: AvatarConfig;
  colour?: ColourHook;
  features?: FeatureVerdict;
};

/* ───────────── visibility ───────────── */

const FACE_ACC = ["glasses", "sunglasses", "earrings", "headphones", "cap", "beanie", "headband", "earbuds", "bucket-hat"];
const BUST_ACC = [...FACE_ACC, "chain", "towel", "backpack"];
/** Accessories each view can show (the wrist, hands and lower body are only in the full figure). */
export const ACCESSORY_VIEWS: Record<EditorView, string[]> = { face: FACE_ACC, bust: BUST_ACC, full: [...BUST_ACC, "watch", "bracelet", "ring"] };
const FACE_SLOTS: EditorSlotId[] = ["preset", "skin", "face", "eyes", "eyeColor", "brows", "nose", "lips", "hair", "hairColor", "beard", "accessories"];
/** Slots each view shows. */
export const SLOT_VIEWS: Record<EditorView, EditorSlotId[]> = {
  face: FACE_SLOTS,
  bust: [...FACE_SLOTS, "top"],
  full: [...FACE_SLOTS, "top", "build", "bottom", "shoes"],
};

const SECTIONS: { id: EditorSectionId; label: string; slots: EditorSlotId[] }[] = [
  { id: "face", label: "Face", slots: ["preset", "skin", "eyeColor", "face", "eyes", "brows", "nose", "lips"] },
  { id: "hair", label: "Hair", slots: ["hair", "hairColor", "beard"] },
  { id: "body", label: "Body", slots: ["build"] },
  { id: "outfit", label: "Outfit", slots: ["top", "bottom", "shoes"] },
  { id: "accessories", label: "Accessories", slots: ["accessories"] },
];
const SLOT_LABEL: Record<EditorSlotId, string> = {
  preset: "Face",
  skin: "Skin tone",
  face: "Face shape",
  eyes: "Eye shape",
  eyeColor: "Eye colour",
  brows: "Brows",
  nose: "Nose",
  lips: "Lips",
  hair: "Hairstyle",
  hairColor: "Hair colour",
  beard: "Beard",
  build: "Build",
  top: "Top",
  bottom: "Bottom",
  shoes: "Shoes",
  accessories: "Accessories",
};
const COLOUR_SLOTS: EditorColourSlot[] = ["skin", "hairColor", "eyeColor"];
const isColour = (s: EditorSlotId): s is EditorColourSlot => (COLOUR_SLOTS as string[]).includes(s);
const LONG_HAIR = new Set(["long", "shoulder", "locs", "box-braids", "braid", "half-up", "ponytail", "high-ponytail", "twists"]);
/** Accessories drawn per body build in the full view (compat garments-per-build logic: they follow the silhouette). */
const ACC_PER_BUILD = new Set(["backpack", "towel"]);

/* ───────────── engine ───────────── */

let defaultEngine: RasterEngine | undefined;
const engineOf = (o: EditorOptions): RasterEngine => o.engine ?? (defaultEngine ??= createRasterEngine(RASTER_MANIFEST));
const rasterViewOf = (v: EditorView): RasterView => (v === "full" ? "full" : "bust");

/** face / bust need the bust master (always shipped); full needs a full-body master with body anchors. */
export function viewAvailability(g: Gender, opts: EditorOptions = {}): ViewAvailability[] {
  const e = engineOf(opts);
  const full = e.rasterHasView(g, "full");
  return [
    { view: "face", available: e.rasterHasView(g, "bust"), requires: [] },
    { view: "bust", available: e.rasterHasView(g, "bust"), requires: [] },
    { view: "full", available: full, requires: full ? [] : [`${g}_full_master`] },
  ];
}

/* ───────────── plan signature ───────────── */

/** What is drawn: ordered layers (id, file, box) + the blink overlay + declared colour transforms. */
function signature(r: RasterResult, transforms: (ColourTransform | undefined)[]): string {
  const layers = r.layers.map((l) => `${l.id}|${l.src}|${l.x},${l.y},${l.w},${l.h}`).join(";");
  const blink = r.blink ? `${r.blink.src}|${r.blink.x},${r.blink.y}` : "-";
  return `${layers}#${blink}#${JSON.stringify(transforms.filter(Boolean))}`;
}

/** Declared transforms of a config's colours (none without a hook). */
function transformsOf(c: AvatarConfig, view: RasterView, hook: ColourHook | undefined): (ColourTransform | undefined)[] {
  if (!hook) return [];
  return COLOUR_SLOTS.map((k) => hook(c.gender, k, c[k] as string, view, c));
}

/* ───────────── requirements (asset ids, AVATAR_ASSET_PRODUCTION_LIST.md) ───────────── */

function masterTone(g: Gender, e: RasterEngine): string {
  return studioSwatchOf("skin", (e.RASTER_MASTERS[g].depicts.skin as string) ?? "")?.id ?? "warm";
}
const toneOf = (c: AvatarConfig, e: RasterEngine): string => studioSwatchOf("skin", c.skin)?.id ?? masterTone(c.gender, e);

function requiresFor(c: AvatarConfig, slot: EditorSlotId, id: string, view: RasterView, e: RasterEngine, viewOk: boolean): string[] {
  const g = c.gender;
  const out: string[] = [];
  if (!viewOk) out.push(`${g}_${view}_master`);
  const tone = toneOf(c, e);
  // V5 (AVATAR_V5_CONTRACT.md): heads live on the bust canvas for every view; a view draws them on a body base
  const bodies = e.rasterHasBodies(g, view);
  const needBody = (build: string, t: string) => (e.rasterBody(g, view, build, t) ? [] : [`${g}_${view}_base_${build}~${t}`]);
  switch (slot) {
    case "preset":
      out.push(headAssetId(g, id, tone, "bust"), ...needBody(c.build, tone));
      break;
    case "skin":
      if (bodies) out.push(headAssetId(g, presetOf(c)?.id ?? "p01", id, "bust"), ...needBody(c.build, id));
      else out.push(view === "bust" ? `${g}_bust_master_${id}` : `${g}_full_master_${id}`);
      break;
    case "eyeColor":
      out.push(`colour:eyeColor:${id}`);
      break;
    case "hairColor":
      out.push(`${g}_${view}_hair_${c.hair}~${id}`);
      break;
    case "face":
    case "eyes":
    case "brows":
    case "nose":
    case "lips":
      // + verdict:v4b-feature-<slot> while the feature is not proven separable (added by buildSlot)
      out.push(`${g}_${view}_${slot}_${id}~${tone}`);
      break;
    case "hair":
      out.push(`${g}_${view}_hair_${id}`);
      if (LONG_HAIR.has(id)) out.push(`${g}_${view}_hairback_${id}`);
      break;
    case "beard":
      // clean shave: the master shows stubble, a layer can only add pixels → a shaved face per tone
      out.push(id === "none" ? `${g}_${view}_beard_none~${tone}` : `${g}_${view}_beard_${id}`);
      break;
    case "top":
    case "bottom":
      out.push(view === "full" ? `${g}_full_${slot}_${id}~${c.build}` : `${g}_bust_${slot}_${id}`);
      break;
    case "shoes":
      out.push(`${g}_full_shoes_${id}`);
      break;
    case "build":
      out.push(`${g}_${view}_base_${id}~${tone}`);
      break;
    case "accessories":
      out.push(view === "full" && ACC_PER_BUILD.has(id) ? `${g}_full_acc_${id}~${c.build}` : `${g}_${view}_acc_${id}`);
      break;
  }
  if (slot !== "preset" && !isColour(slot) && !studioAccepted(slot, g, id)) out.push(`engine:promote:${slot}:${id}`);
  return [...new Set(out)];
}

/* ───────────── slots ───────────── */

type Candidate = { id: string; label: string; patch: Partial<AvatarConfig>; swatch?: string; accepted: boolean; selected: boolean; thumbKey?: [keyof AvatarConfig, string] };

function candidates(c: AvatarConfig, slot: EditorSlotId): Candidate[] {
  const g = c.gender;
  if (slot === "preset") {
    const cur = presetOf(c)?.id;
    return FACE_PRESETS[g].map((p) => ({ id: p.id, label: p.label, patch: presetPatch(p), accepted: true, selected: p.id === cur }));
  }
  return studioOptions(slot, g).map((o: StudioOption) => {
    const label = studioLabel(o, g);
    if (isColour(slot)) {
      const hex = (o.hex as string).toUpperCase();
      return { id: o.id, label, patch: { [slot]: hex }, swatch: hex, accepted: true, selected: String(c[slot]).toUpperCase() === hex, thumbKey: [slot, hex] };
    }
    if (slot === "accessories") {
      const on = c.accessories.includes(o.id);
      return { id: o.id, label, patch: { accessories: on ? c.accessories.filter((a) => a !== o.id) : [...c.accessories, o.id] }, accepted: studioAccepted(slot, g, o.id), selected: on, thumbKey: ["accessories", o.id] };
    }
    return { id: o.id, label, patch: { [slot]: o.id }, accepted: studioAccepted(slot, g, o.id), selected: c[slot] === o.id, thumbKey: [slot, o.id] };
  });
}

/**
 * Where a slot is evaluated: the requested view if it shows it, else the closest view that does. V5: a bust with
 * body bases (per build) shows the build too, so the build is evaluated (and offered) there.
 */
function evalView(slot: EditorSlotId, view: EditorView, g: Gender, e: RasterEngine): { inView: boolean; at: EditorView } {
  if (slot === "build" && view !== "full" && e.rasterHasBodies(g, "bust")) return { inView: view === "bust", at: "bust" };
  if (SLOT_VIEWS[view].includes(slot)) return { inView: true, at: view };
  return { inView: false, at: SLOT_VIEWS.bust.includes(slot) ? "bust" : "full" };
}

function buildSlot(c: AvatarConfig, slot: EditorSlotId, view: EditorView, o: EditorOptions, e: RasterEngine, reference: AvatarConfig): EditorSlot {
  const g = c.gender;
  const { inView, at } = evalView(slot, view, g, e);
  const rv = rasterViewOf(at);
  const viewOk = e.rasterHasView(g, rv);
  const kind: EditorSlot["kind"] = slot === "preset" ? "preset" : slot === "accessories" ? "multi" : isColour(slot) ? "swatch" : "single";
  const feature = (FACE_FEATURE_KEYS as readonly string[]).includes(slot) ? (slot as FaceFeatureKey) : undefined;
  const independent = feature ? isIndependent(o.features, feature) : true;
  const cands = candidates(c, slot);
  const plan = (cfg: AvatarConfig): RasterResult | undefined => (viewOk ? e.composeRaster(cfg, reference, rv) : undefined);

  type Row = Candidate & { drawn: boolean; sig?: string; reason?: string; derivable?: boolean; covered?: boolean };
  const rows: Row[] = cands.map((cd) => {
    const row: Row = { ...cd, drawn: false };
    if (!viewOk) return { ...row, reason: `no ${rv} master for this base yet` };
    if (feature && !independent) return { ...row, reason: "face features change through presets until V4-B proves this feature separable" };
    if (slot === "accessories" && !ACCESSORY_VIEWS[at].includes(cd.id)) return { ...row, reason: `not visible in the ${at} view` };
    const next = { ...c, ...cd.patch } as AvatarConfig;
    const r = plan(next) as RasterResult;
    const tr = transformsOf(next, rv, o.colour);
    // a part that exists but failed QA is not drawn by the studio: treat it as missing
    const key: keyof AvatarConfig = slot === "preset" ? "face" : (slot as keyof AvatarConfig);
    // a per-build part counts only where it can be drawn: in V5 composition, for the chosen build (contract §2.5)
    const usable = (p: (typeof e.RASTER_PARTS)[number]) => !p.build || (!!r.v5?.active && p.build === next.build);
    // lab engine ({ experimental: true }): V5 parts held back only for the lab verdict count as accepted
    const okQa = (p: (typeof e.RASTER_PARTS)[number]) => p.qa.status === "ok" || (e.experimental && p.qa.failures.length > 0 && p.qa.failures.every((f) => f.startsWith("experimental (V5)")));
    const rejected = slot !== "preset" && e.RASTER_PARTS.some((p) => p.gender === g && p.view === rv && p.key === key && p.value === cd.id && !okQa(p) && usable(p));
    const missingKeys = slot === "preset" ? [...FACE_FEATURE_KEYS] : [key];
    let drawn = !rejected && !r.missing.some((m) => (missingKeys as string[]).includes(m.key as string));
    if (isColour(slot) && !drawn && o.colour?.(g, slot, cd.swatch as string, rv, next)) drawn = true;
    if (slot === "accessories") {
      // drawn only with a QA-accepted part; it works when toggling it changes the plan (a covered one does not)
      drawn = e.RASTER_PARTS.some((p) => p.gender === g && p.view === rv && p.key === "accessories" && p.value === cd.id && okQa(p) && usable(p));
      if (!drawn) return { ...row, reason: rejected ? "rejected by QA" : "not illustrated yet" };
      const without = { ...c, accessories: c.accessories.filter((a) => a !== cd.id) };
      const withIt = { ...c, accessories: [...new Set([...c.accessories, cd.id])] };
      const rw = plan(withIt) as RasterResult;
      const a = signature(plan(without) as RasterResult, transformsOf(without, rv, o.colour));
      const b = signature(rw, transformsOf(withIt, rv, o.colour));
      if (a === b) return { ...row, covered: true, reason: rw.hidden.accessories.includes(cd.id) ? "covered by the current look" : "draws nothing in this look" };
      return { ...row, drawn: true, sig: b };
    }
    const derivable = isColour(slot) && !drawn && !rejected && colourPlan(slot as ColourKey, cd.swatch as string, [String(e.RASTER_MASTERS[g].depicts[slot] ?? "")]).use === "tint";
    return { ...row, drawn, sig: signature(r, tr), derivable, reason: rejected ? "rejected by QA" : drawn ? undefined : derivable ? "derivable by tint: waiting for the V4-B colour verdict" : "not illustrated yet" };
  });

  // visual = drawn, and the slot holds at least two different drawn plans; duplicates of an earlier plan are not
  const drawnSigs = new Set(rows.filter((r) => r.drawn).map((r) => r.sig));
  const seen = new Set<string>();
  const working: EditorOption[] = [];
  const planned: EditorOption[] = [];
  let fixed: EditorOption | undefined;
  for (const r of rows) {
    const base = {
      id: r.id,
      label: r.label,
      selected: r.selected,
      accepted: r.accepted,
      patch: r.patch,
      ...(r.swatch ? { swatch: r.swatch } : {}),
      ...(r.thumbKey && e.rasterThumb(g, r.thumbKey[0], r.thumbKey[1]) ? { thumbnail: `${r.thumbKey[0]}:${r.thumbKey[1]}` } : {}),
    };
    const multi = slot === "accessories";
    const visual = r.drawn && (multi || (drawnSigs.size >= 2 && !seen.has(r.sig as string)));
    if (r.drawn && r.sig) seen.add(r.sig);
    if (visual && r.accepted) {
      working.push({ ...base, availability: "illustrated", effect: "visual", selectable: true, requires: [] });
      continue;
    }
    if (r.drawn && !multi && drawnSigs.size < 2 && !fixed) {
      fixed = { ...base, availability: "illustrated", effect: "none", selectable: false, requires: [], reason: "the only illustrated look of this slot" };
      continue;
    }
    if (r.covered) {
      planned.push({ ...base, availability: "illustrated", effect: "none", selectable: false, requires: [], reason: r.reason });
      continue;
    }
    // an accessory the evaluated view cannot show (watch in the bust) is produced for the full figure
    const accFull = slot === "accessories" && !ACCESSORY_VIEWS[at].includes(r.id);
    const req = accFull ? requiresFor(c, slot, r.id, "full", e, e.rasterHasView(g, "full")) : requiresFor(c, slot, r.id, rv, e, viewOk);
    if (feature && !independent) req.unshift(`verdict:v4b-feature-${feature}`);
    planned.push({
      ...base,
      availability: r.drawn ? "illustrated" : r.derivable ? "derivable" : "planned",
      effect: "none",
      selectable: false,
      requires: req.length ? req : [`engine:promote:${slot}:${r.id}`],
      reason: r.drawn ? (r.accepted ? "same picture as another option" : "illustrated but not storable yet") : r.reason,
    });
  }
  // derivable first, then planned, each in catalogue order
  planned.sort((a, b) => rank(a) - rank(b));
  const selected = cands.filter((x) => x.selected).map((x) => x.id);
  return {
    id: slot,
    label: SLOT_LABEL[slot],
    kind,
    inView,
    ...(viewOk ? { evaluatedIn: rv } : {}),
    ...(feature ? { advanced: true } : {}),
    selected,
    working,
    ...(fixed ? { fixed } : {}),
    planned,
  };
}
const rank = (o: EditorOption) => (o.availability === "illustrated" ? 0 : o.availability === "derivable" ? 1 : 2);

/* ───────────── model ───────────── */

/** The editor for a config in a view. Input is sanitized first (any shape gives a model). */
export function editorModel(input: unknown, view: EditorView = "bust", opts: EditorOptions = {}): EditorModel {
  const { config: c } = sanitize(input);
  const e = engineOf(opts);
  const reference = opts.reference ?? DEFAULTS[c.gender];
  const views = viewAvailability(c.gender, opts);
  const viewAvailable = views.find((v) => v.view === view)?.available ?? false;
  const anyFeature = FACE_FEATURE_KEYS.some((k) => isIndependent(opts.features, k));
  const sections: EditorSection[] = SECTIONS.map((s) => ({
    id: s.id,
    label: s.label,
    slots: s.slots.filter((slot) => !(slot === "beard" && c.gender === "f")).map((slot) => buildSlot(c, slot, view, opts, e, reference)),
  })).filter((s) => s.slots.length > 0);
  const counts = { working: 0, fixed: 0, planned: 0 };
  for (const s of sections)
    for (const sl of s.slots) {
      counts.working += sl.working.length;
      counts.fixed += sl.fixed ? 1 : 0;
      counts.planned += sl.planned.length;
    }
  return { gender: c.gender, view, viewAvailable, views, faceModel: anyFeature ? "presets+features" : "presets", sections, counts };
}

/** Apply an option of the model to a config (sanitized result; unknown slot/option → config unchanged). */
export function applyEditorOption(input: unknown, slot: EditorSlotId, optionId: string): AvatarConfig {
  const { config: c } = sanitize(input);
  const cand = candidates(c, slot).find((x) => x.id === optionId);
  if (!cand) return c;
  return sanitize({ ...c, ...cand.patch }).config;
}

/** All options of a model, flattened (tests, analytics). */
export function editorOptions(m: EditorModel): { slot: EditorSlotId; group: "working" | "fixed" | "planned"; option: EditorOption }[] {
  const out: { slot: EditorSlotId; group: "working" | "fixed" | "planned"; option: EditorOption }[] = [];
  for (const s of m.sections)
    for (const sl of s.slots) {
      for (const option of sl.working) out.push({ slot: sl.id, group: "working", option });
      if (sl.fixed) out.push({ slot: sl.id, group: "fixed", option: sl.fixed });
      for (const option of sl.planned) out.push({ slot: sl.id, group: "planned", option });
    }
  return out;
}
