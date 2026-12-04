/**
 * compose(config) → Model: the ordered, rigged draw list for one avatar.
 * Pure and deterministic (same input → same output), so it renders identically on server,
 * client, in thumbnails and in a future native renderer.
 */
import { ACCESSORIES, BEARDS, BROW_SHAPES, BUILDS, EAR_SHAPES, EXPRESSIONS, EYE_SHAPES, FACE_SHAPES, LIP_SHAPES, NOSE_SHAPES, find } from "./catalog.ts";
import type { AvatarConfig } from "./config.ts";
import { arms, groundShadow, legs, neckOutline, torsoSkin, type BuildP } from "./parts/body.ts";
import { beard, bodyAccessories, headAccessories } from "./parts/extras.ts";
import { bottom, shoes, top } from "./parts/garments.ts";
import { hair } from "./parts/hair.ts";
import { brows, ears, eyeDetail, eyes, headOutline, headSkin, lid, lidPivot, lips, neckShadow, nose, type BrowP, type EyeP, type FaceP, type LipP, type NoseP } from "./parts/head.ts";
import { CX } from "./parts/util.ts";
import type { Layer, Model } from "./types.ts";

/**
 * Runs of consecutive shapes sharing one clip. Renderers apply the clip once per run
 * (one mask per group instead of one per path): measured as the main paint cost in Chromium.
 */
export function clipRuns<S extends { clip?: string }>(shapes: S[], clips: Record<string, string>): { clip?: string; shapes: S[] }[] {
  const runs: { clip?: string; shapes: S[] }[] = [];
  for (const s of shapes) {
    const clip = s.clip && clips[s.clip] ? s.clip : undefined;
    const last = runs[runs.length - 1];
    if (last && last.clip === clip) last.shapes.push(s);
    else runs.push({ clip, shapes: [s] });
  }
  return runs;
}

export const LAYER_ORDER = [
  "shadow",
  "hairBack",
  "arms",
  "torso",
  "legs",
  "shoes",
  "bottom",
  "top",
  "bodyAcc",
  "ears",
  "head",
  "eyes",
  "lidL",
  "lidR",
  "brows",
  "nose",
  "lips",
  "beard",
  "hairFront",
  "headAcc",
] as const;

function femaleBuild(b: BuildP): BuildP {
  return {
    ...b,
    shoulder: b.shoulder * 0.8,
    chest: b.chest * 0.9,
    waist: b.waist * 0.86,
    hip: b.hip * 1.12,
    arm: b.arm * 0.82,
    forearm: b.forearm * 0.82,
    thigh: b.thigh * 1.06,
    calf: b.calf * 0.95,
    neck: b.neck * 0.8,
    mass: b.mass * 0.5,
  };
}

function femaleFace(p: FaceP): FaceP {
  return { ...p, jaw: p.jaw - 5, chin: p.chin - 3, chinY: p.chinY - 4 };
}

/** Head size relative to the body rig: ~7.3 heads tall, natural adult proportions. */
export const headScaleFor = (g: AvatarConfig["gender"]) => (g === "f" ? 0.8 : 0.84);
export const HEAD_DROP = 16;
export const bodyScaleFor = (g: AvatarConfig["gender"]) => (g === "f" ? 0.94 : 1);

export type ComposeOptions = { /** level of detail: "high" for the main stage, "low" for thumbnails and lists */ lod?: "high" | "low" };

export function compose(c: AvatarConfig, opts: ComposeOptions = {}): Model {
  const detail = opts.lod === "low" ? 0.25 : 1;
  const female = c.gender === "f";
  const baseBuild = find(BUILDS, c.build).p as BuildP;
  const b = female ? femaleBuild(baseBuild) : baseBuild;
  const fp0 = find(FACE_SHAPES, c.face).p as FaceP;
  const fp = female ? femaleFace(fp0) : fp0;
  const ep = find(EYE_SHAPES, c.eyes).p as EyeP;
  const bp = find(BROW_SHAPES, c.brows).p as BrowP;
  const np = find(NOSE_SHAPES, c.nose).p as NoseP;
  const lp = find(LIP_SHAPES, c.lips).p as LipP;
  const ear = find(EAR_SHAPES, c.ears).p;
  const ex = find(EXPRESSIONS, c.expression).p;
  const beardKind = female ? "none" : find(BEARDS, c.beard).id;
  const acc = c.accessories.filter((a) => ACCESSORIES.some((o) => o.id === a));

  const h = hair(c.hair, fp, c.hairColor, female, detail);
  const e = eyes(ep, c.eyeColor, female);
  const bd = beard(beardKind, fp, lp, c.hairColor, detail);

  const clips: Record<string, string> = {
    head: headOutline(fp),
    neck: neckOutline(b),
    ...e.clips,
    ...h.clips,
    ...bd.clips,
  };

  const layers: Layer[] = [
    { id: "shadow", rig: "root", shapes: groundShadow(b) },
    { id: "hairBack", rig: "head", shapes: h.back },
    { id: "arms", rig: "upper", shapes: arms(b, c.skin, female) },
    { id: "torso", rig: "upper", shapes: torsoSkin(b, c.skin, female) },
    { id: "legs", rig: "root", shapes: c.bottom === "shorts" ? legs(b, c.skin, female) : [] },
    { id: "shoes", rig: "root", shapes: shoes(c.shoes, b, c.shoesColor, female) },
    { id: "bottom", rig: "root", shapes: bottom(c.bottom, b, c.bottomColor, female) },
    { id: "top", rig: "upper", shapes: top(c.top, b, c.topColor, female) },
    { id: "bodyAcc", rig: "upper", shapes: bodyAccessories(acc, b, female, c.top) },
    { id: "ears", rig: "head", shapes: ears(fp, ear.size, ear.out, c.skin) },
    { id: "head", rig: "head", shapes: [...neckShadow(fp), ...headSkin(fp, c.skin, female)] },
    { id: "eyes", rig: "head", shapes: [...e.shapes, ...eyeDetail(ep)] },
    { id: "lidL", rig: "lidL", shapes: lid(-1, ep, c.skin, female) },
    { id: "lidR", rig: "lidR", shapes: lid(1, ep, c.skin, female) },
    { id: "brows", rig: "head", shapes: brows(bp, c.hairColor, ex.brow) },
    { id: "nose", rig: "head", shapes: nose(np, c.skin) },
    { id: "lips", rig: "head", shapes: lips(lp, c.skin, ex.smile, female) },
    { id: "beard", rig: "head", shapes: bd.shapes },
    { id: "hairFront", rig: "head", shapes: h.front },
    { id: "headAcc", rig: "head", shapes: headAccessories(acc, fp, c.hair) },
  ];

  return {
    layers,
    clips,
    scale: bodyScaleFor(c.gender),
    headScale: headScaleFor(c.gender),
    headDrop: HEAD_DROP,
    anchors: {
      neck: [CX, 452],
      waist: [CX, 940],
      lidL: lidPivot(-1, ep),
      lidR: lidPivot(1, ep),
      ground: [CX, 1938],
      face: [CX, 330],
    },
  };
}
