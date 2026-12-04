/**
 * EVOLV Avatar Studio — v0.3 "render concept".
 *
 * An interactive CONCEPT built from pre-rendered, interchangeable images. It is not a
 * real-time 3D model. The final images are produced separately and must follow
 * ASSET_MANIFEST.md (generated from this file: `npm run assets:manifest`).
 *
 * This file is the single source of truth for:
 *   - the options of every category;
 *   - the layer stack, bottom to top;
 *   - which option axes each layer depends on, i.e. which features combine as layers
 *     and which need separate renders;
 *   - file naming, so the manifest, the UI and the tests can never diverge.
 */

export type Gender = "m" | "f";
export type Framing = "full" | "portrait";
export type Opt = { id: string; label: string; swatch?: string; mvp?: boolean };

/* ───────────────────────────── options ───────────────────────────── */

export const SKIN: Opt[] = [
  { id: "s1", label: "Porcelain", swatch: "#F1D3BC" },
  { id: "s2", label: "Light", swatch: "#E0B591", mvp: true },
  { id: "s3", label: "Medium", swatch: "#C99A78" },
  { id: "s4", label: "Olive", swatch: "#A8754F", mvp: true },
  { id: "s5", label: "Brown", swatch: "#7D5236" },
  { id: "s6", label: "Deep", swatch: "#563726", mvp: true },
];

export const BUILD: Opt[] = [
  { id: "lean", label: "Lean" },
  { id: "athletic", label: "Athletic", mvp: true },
  { id: "strong", label: "Strong", mvp: true },
];

/** All outfits are black, elegant and sporty; footwear is part of the outfit. */
export const OUTFIT: Record<Gender, Opt[]> = {
  m: [
    { id: "tee", label: "Performance tee", mvp: true },
    { id: "hoodie", label: "Tech zip hoodie", mvp: true },
    { id: "tank", label: "Training tank" },
  ],
  f: [
    { id: "tee", label: "Fitted tee", mvp: true },
    { id: "hoodie", label: "Cropped zip hoodie", mvp: true },
    { id: "tank", label: "Sculpt tank" },
  ],
};

export const FACE: Record<Gender, Opt[]> = {
  m: [
    { id: "oval", label: "Oval", mvp: true },
    { id: "square", label: "Square" },
    { id: "angular", label: "Angular", mvp: true },
  ],
  f: [
    { id: "oval", label: "Oval", mvp: true },
    { id: "heart", label: "Heart" },
    { id: "angular", label: "Angular", mvp: true },
  ],
};

export const EYES: Opt[] = [
  { id: "brown", label: "Brown", swatch: "#4A2E1F", mvp: true },
  { id: "hazel", label: "Hazel", swatch: "#6B5A2E" },
  { id: "green", label: "Green", swatch: "#3F5F3A" },
  { id: "blue", label: "Blue", swatch: "#3D5A78", mvp: true },
  { id: "grey", label: "Grey", swatch: "#6E7377" },
];

/** `back: true` = the style has strands behind the shoulders, so it needs a second layer under the body. */
export const HAIR: Record<Gender, (Opt & { back: boolean })[]> = {
  m: [
    { id: "crop", label: "Textured crop", back: false, mvp: true },
    { id: "slick", label: "Slick back", back: false },
    { id: "fade", label: "Buzz fade", back: false, mvp: true },
    { id: "curls", label: "Curls", back: false, mvp: true },
    { id: "waves", label: "Medium waves", back: true },
  ],
  f: [
    { id: "long", label: "Long straight", back: true, mvp: true },
    { id: "ponytail", label: "Sleek ponytail", back: true, mvp: true },
    { id: "bob", label: "Bob", back: false },
    { id: "curls", label: "Curls", back: true, mvp: true },
    { id: "bun", label: "Top bun", back: false },
  ],
};

export const HAIR_COLOR: Opt[] = [
  { id: "black", label: "Black", swatch: "#151515", mvp: true },
  { id: "darkbrown", label: "Dark brown", swatch: "#3B2418", mvp: true },
  { id: "chestnut", label: "Chestnut", swatch: "#6B4A35" },
  { id: "sand", label: "Sand blonde", swatch: "#CDAE82", mvp: true },
  { id: "silver", label: "Silver", swatch: "#A9A9A6" },
];

/** Beard colour always follows the hair colour. `none` produces no layer. */
export const BEARD: Opt[] = [
  { id: "none", label: "Clean", mvp: true },
  { id: "stubble", label: "Stubble", mvp: true },
  { id: "short", label: "Short" },
  { id: "full", label: "Full", mvp: true },
];

export const ACCESSORIES: Opt[] = [
  { id: "watch", label: "Watch", mvp: true },
  { id: "chain", label: "Chain" },
  { id: "glasses", label: "Glasses", mvp: true },
];

/* ───────────────────────────── config ───────────────────────────── */

export type Config = {
  gender: Gender;
  skin: string;
  build: string;
  outfit: string;
  face: string;
  eyes: string;
  hair: string;
  hairColor: string;
  beard: string;
  accessories: string[];
};

export const DEFAULTS: Record<Gender, Config> = {
  m: { gender: "m", skin: "s4", build: "athletic", outfit: "tee", face: "oval", eyes: "brown", hair: "crop", hairColor: "darkbrown", beard: "stubble", accessories: [] },
  f: { gender: "f", skin: "s2", build: "athletic", outfit: "tee", face: "oval", eyes: "brown", hair: "ponytail", hairColor: "darkbrown", beard: "none", accessories: [] },
};

/** Switch gender, keeping every value that is valid for both and resetting the others. */
export function switchGender(c: Config, g: Gender): Config {
  if (c.gender === g) return c;
  const d = DEFAULTS[g];
  const keep = (v: string, opts: Opt[], fb: string) => (opts.some((o) => o.id === v) ? v : fb);
  return {
    ...d,
    skin: c.skin,
    build: c.build,
    eyes: c.eyes,
    hairColor: c.hairColor,
    accessories: c.accessories,
    outfit: keep(c.outfit, OUTFIT[g], d.outfit),
    face: keep(c.face, FACE[g], d.face),
    hair: keep(c.hair, HAIR[g], d.hair),
    beard: g === "m" ? c.beard : "none",
  };
}

/* ───────────────────────────── layers ───────────────────────────── */

type Axis = "gender" | "skin" | "build" | "outfit" | "face" | "eyes" | "hair" | "hairColor" | "beard";

export type LayerSpec = {
  id: string;
  label: string;
  /** Option axes this layer's image depends on. Every other axis can change underneath it. */
  axes: Axis[];
  framings: Framing[];
  alpha: boolean;
  /** Return false when the layer does not exist for this config (e.g. no beard). */
  when?: (c: Config) => boolean;
  /** Approximate zone in the frame, as percentages [x, y, w, h], for the blueprint preview. */
  zone: Record<Framing, [number, number, number, number]>;
  /** Production notes for the artist: what must stay identical so the layer composites cleanly. */
  note: string;
};

const hairStyle = (c: Config) => HAIR[c.gender].find((h) => h.id === c.hair);

/** Bottom → top. */
export const LAYERS: LayerSpec[] = [
  {
    id: "shadow",
    label: "Contact shadow",
    axes: ["gender", "build"],
    framings: ["full"],
    alpha: true,
    zone: { full: [22, 88, 56, 8], portrait: [0, 0, 0, 0] },
    note: "Shadow catcher only (black + alpha), multiply-ready. Same floor plane and key light for every build.",
  },
  {
    id: "hairback",
    label: "Hair (back strands)",
    axes: ["gender", "hair", "hairColor"],
    framings: ["full", "portrait"],
    alpha: true,
    when: (c) => !!hairStyle(c)?.back,
    zone: { full: [36, 6, 28, 24], portrait: [18, 8, 64, 70] },
    note: "Only the strands that fall BEHIND the neck/shoulders. Rendered with the body as a holdout matte.",
  },
  {
    id: "body",
    label: "Body · skin & build",
    axes: ["gender", "skin", "build"],
    framings: ["full", "portrait"],
    alpha: true,
    zone: { full: [26, 14, 48, 76], portrait: [6, 52, 88, 48] },
    note: "Full body in a black seamless base layer (underwear level), neck included. Head excluded above the jawline blend line. Pose, camera and lights locked.",
  },
  {
    id: "outfit",
    label: "Clothing",
    axes: ["gender", "build", "outfit"],
    framings: ["full", "portrait"],
    alpha: true,
    zone: { full: [25, 18, 50, 72], portrait: [4, 62, 92, 38] },
    note: "Garments and shoes only, with the body as holdout. Bake garment contact shadows on skin into semi-transparent black pixels. Left wrist must stay visible in every outfit (watch).",
  },
  {
    id: "watch",
    label: "Watch",
    axes: ["gender", "build"],
    framings: ["full"],
    alpha: true,
    when: (c) => c.accessories.includes("watch"),
    zone: { full: [64, 48, 6, 4], portrait: [0, 0, 0, 0] },
    note: "Left wrist. Wrist position differs per build, so one render per build.",
  },
  {
    id: "chain",
    label: "Chain",
    axes: ["gender", "build", "outfit"],
    framings: ["full", "portrait"],
    alpha: true,
    when: (c) => c.accessories.includes("chain"),
    zone: { full: [44, 19, 12, 6], portrait: [34, 64, 32, 12] },
    note: "Sits on the neckline, so it depends on both chest shape (build) and collar (outfit).",
  },
  {
    id: "head",
    label: "Head · face & skin",
    axes: ["gender", "face", "skin"],
    framings: ["full", "portrait"],
    alpha: true,
    zone: { full: [41, 5, 18, 12], portrait: [30, 10, 40, 52] },
    note: "Head and upper neck, feathered into the body neck along a fixed blend line. Cranium, ears, eyelids and eye positions are IDENTICAL across face shapes (only jaw, cheeks, nose and chin vary). Rendered bald and without brows (brows live in the hair layer so they follow the hair colour).",
  },
  {
    id: "eyes",
    label: "Iris colour",
    axes: ["gender", "eyes"],
    framings: ["full", "portrait"],
    alpha: true,
    zone: { full: [46, 9, 8, 1.5], portrait: [38, 32, 24, 5] },
    note: "Iris + pupil only, pre-cut to the shared eyelid aperture. Works only because eyelids are identical across face shapes. Includes the cornea highlight.",
  },
  {
    id: "beard",
    label: "Beard",
    axes: ["gender", "face", "beard", "hairColor"],
    framings: ["full", "portrait"],
    alpha: true,
    when: (c) => c.gender === "m" && c.beard !== "none",
    zone: { full: [43, 11, 14, 6], portrait: [32, 36, 36, 26] },
    note: "Follows the jaw, so one render per face shape. Colour follows the hair colour.",
  },
  {
    id: "glasses",
    label: "Glasses",
    axes: ["gender", "face"],
    framings: ["full", "portrait"],
    alpha: true,
    when: (c) => c.accessories.includes("glasses"),
    zone: { full: [44, 8, 12, 3], portrait: [30, 28, 40, 12] },
    note: "Black acetate frame. Temples end where hair begins; the hair layer covers them.",
  },
  {
    id: "hair",
    label: "Hair",
    axes: ["gender", "hair", "hairColor"],
    framings: ["full", "portrait"],
    alpha: true,
    zone: { full: [38, 3, 24, 14], portrait: [20, 2, 60, 48] },
    note: "Front hair plus eyebrows, rendered on the shared cranium, so it is independent of face shape. Includes its own contact shadow on forehead and neck as semi-transparent black.",
  },
];

/* ───────────────────────────── naming ───────────────────────────── */

const axisValue = (c: Config, a: Axis) => (a === "gender" ? c.gender : (c[a] as string));

export function fileFor(layer: LayerSpec, c: Config, framing: Framing): string {
  const parts = layer.axes.filter((a) => a !== "gender").map((a) => axisValue(c, a));
  return `/avatar/render/${framing}/${c.gender}/${layer.id}/${[layer.id, c.gender, ...parts].join("_")}.webp`;
}

export type ResolvedLayer = { layer: LayerSpec; file: string };

/** The ordered image stack for one configuration. */
export function resolveLayers(c: Config, framing: Framing): ResolvedLayer[] {
  return LAYERS.filter((l) => l.framings.includes(framing) && (l.when ? l.when(c) : true)).map((l) => ({ layer: l, file: fileFor(l, c, framing) }));
}

/* ───────────────────────────── manifest ───────────────────────────── */

export const FRAMING_SPEC: Record<Framing, { size: [number, number]; master: [number, number]; description: string }> = {
  full: {
    size: [1440, 1920],
    master: [2880, 3840],
    description: "Full body, 3/4 front (15° yaw to camera-left), feet on baseline y=1800 px, head top ≈ y=180 px (male 1.80 m). Lens 85 mm equivalent, camera at chest height.",
  },
  portrait: {
    size: [1440, 1920],
    master: [2880, 3840],
    description: "Head and shoulders, same yaw and lighting as full. Eye line at y=620 px, chin ≈ y=1000 px, shoulders cropped at the bottom edge. Lens 135 mm equivalent.",
  },
};

export type ManifestRow = {
  file: string;
  layer: string;
  framing: Framing;
  gender: Gender;
  characteristics: string;
  width: number;
  height: number;
  format: string;
  alpha: boolean;
  background: string;
  compatibleWith: string;
  mvp: boolean;
};

function axisOptions(a: Axis, g: Gender): Opt[] {
  switch (a) {
    case "skin":
      return SKIN;
    case "build":
      return BUILD;
    case "outfit":
      return OUTFIT[g];
    case "face":
      return FACE[g];
    case "eyes":
      return EYES;
    case "hair":
      return HAIR[g];
    case "hairColor":
      return HAIR_COLOR;
    case "beard":
      return BEARD.filter((b) => b.id !== "none");
    default:
      return [];
  }
}

const AXIS_LABEL: Record<Axis, string> = { gender: "gender", skin: "skin", build: "build", outfit: "outfit", face: "face", eyes: "eyes", hair: "hair", hairColor: "hair colour", beard: "beard" };
const ALL_AXES: Axis[] = ["skin", "build", "outfit", "face", "eyes", "hair", "hairColor", "beard"];

/** Every image the system can request: one row per (framing × layer × variant). */
export function buildManifest(): ManifestRow[] {
  const rows: ManifestRow[] = [];
  for (const g of ["m", "f"] as Gender[]) {
    for (const framing of ["full", "portrait"] as Framing[]) {
      for (const layer of LAYERS) {
        if (!layer.framings.includes(framing)) continue;
        if (layer.id === "beard" && g === "f") continue;
        const axes = layer.axes.filter((a) => a !== "gender");
        let combos: Record<string, Opt>[] = [{}];
        for (const a of axes) {
          let opts = axisOptions(a, g);
          if (layer.id === "hairback" && a === "hair") opts = HAIR[g].filter((h) => h.back);
          combos = combos.flatMap((cmb) => opts.map((o) => ({ ...cmb, [a]: o })));
        }
        for (const cmb of combos) {
          const cfg = { ...DEFAULTS[g], ...Object.fromEntries(Object.entries(cmb).map(([k, o]) => [k, o.id])) } as Config;
          const free = ALL_AXES.filter((a) => !axes.includes(a) && !(g === "f" && a === "beard"));
          rows.push({
            file: fileFor(layer, cfg, framing),
            layer: layer.id,
            framing,
            gender: g,
            characteristics: [g === "m" ? "male" : "female", ...axes.map((a) => `${AXIS_LABEL[a]}: ${cmb[a].label}`)].join(" · "),
            width: FRAMING_SPEC[framing].size[0],
            height: FRAMING_SPEC[framing].size[1],
            format: "WebP (lossy, q≈82, sRGB, straight alpha)",
            alpha: layer.alpha,
            background: layer.alpha ? "transparent" : "studio plate",
            compatibleWith: `any ${free.map((a) => AXIS_LABEL[a]).join(", ")}`,
            mvp: axes.every((a) => cmb[a].mvp === true),
          });
        }
      }
    }
  }
  return rows;
}
