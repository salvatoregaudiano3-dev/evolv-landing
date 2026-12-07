/**
 * Editor extension of the avatar engine port (adapter v04+): the V4 editor model, so the app's editor offers only
 * options that visibly change the illustrated avatar and lists the rest apart with the art they need.
 *
 * Destination in evolv-app: `packages/avatar-engine/src/editor-port.ts`, re-exported by `src/index.ts` and
 * `src/public.d.ts`. It does NOT change `AvatarEnginePort` (port v1): an engine that offers the extension has the
 * extra methods below; `editorExtension(engine)` returns them, or `undefined` for an engine without them.
 * Contract request: fold these into a port v2 (see the integration README).
 *
 * Hand-written mirror of the engine's `editor-model.ts` types (no import of `vendor/`, so consumers never type-check
 * the vendored engine); the adapter asserts at compile time that the engine's model is assignable to it.
 *
 * Honesty rule (engine): an option is in `working` only when choosing it changes the drawn raster plan of that view
 * (layer ids, files, boxes); everything else is in `planned` (with `requires`: the asset ids that would make it work)
 * or is the slot's single `fixed` look. Never mix `planned` with `working` in the UI, never let it be chosen.
 */
import type { AvatarConfigV1, AvatarGender } from "@evolv/contracts";

import type { AvatarBox, AvatarEnginePort, AvatarLayer, AvatarThumbnail } from "./port";

/**
 * Engine V5 (landing `AVATAR_V5_CONTRACT.md` §2): a layer of the head group (head, hair, beard, head accessories,
 * derived iris, eyes-closed overlay) is drawn at its box in BUST canvas units, then this affine `[a, b, c, d, e, f]`
 * (SVG `matrix()` order: x' = a·x + c·y + e, y' = b·x + d·y + f) maps it onto the plan's canvas. Port v1
 * `AvatarLayer` has no such field: adapter v04+ adds it (type-only, no new runtime export); renderers read it as
 * `(layer as AvatarLayerV5<S>).transform`. Absent = drawn at its box (every layer of a V4 manifest).
 * Contract request: add `transform?` to `AvatarLayer` in port v2.
 */
export type AvatarLayerTransform = readonly [number, number, number, number, number, number];
export type AvatarLayerV5<S> = AvatarLayer<S> & { transform?: AvatarLayerTransform };

export type EditorView = "face" | "bust" | "full";
export type EditorAvailability = "illustrated" | "derivable" | "planned";
export type EditorSlotId =
  | "preset"
  | "skin"
  | "face"
  | "eyes"
  | "eyeColor"
  | "brows"
  | "nose"
  | "lips"
  | "hair"
  | "hairColor"
  | "beard"
  | "build"
  | "top"
  | "bottom"
  | "shoes"
  | "accessories";
export type EditorSectionId = "face" | "hair" | "body" | "outfit" | "accessories";

export type EditorOptionV4<S> = {
  id: string;
  label: string;
  availability: EditorAvailability;
  /** "visual": choosing it changes the drawn plan of this view; "none": it would change nothing */
  effect: "visual" | "none";
  /** offer it as a choice (visual AND storable by AvatarConfigV1) — only `working` options are */
  selectable: boolean;
  selected: boolean;
  accepted: boolean;
  /** config fields this option writes (apply with `applyOption`, which sanitizes) */
  patch: Partial<AvatarConfigV1>;
  /** colour slots: the hex written */
  swatch?: string;
  /** generated tile, resolved through the app's asset resolver (absent: draw a swatch or a cropped plan) */
  thumbnail?: AvatarThumbnail<S>;
  /** asset / engine / verdict ids that would make it work (empty for working options) */
  requires: string[];
  reason?: string;
};

export type EditorSlotV4<S> = {
  id: EditorSlotId;
  label: string;
  kind: "preset" | "single" | "swatch" | "multi";
  inView: boolean;
  evaluatedIn?: "bust" | "full";
  advanced?: boolean;
  selected: string[];
  working: EditorOptionV4<S>[];
  fixed?: EditorOptionV4<S>;
  planned: EditorOptionV4<S>[];
  /** square region of the bust canvas that shows this slot (crop a layer plan to it for a tile without thumbnail) */
  region: AvatarBox;
};

export type EditorSectionV4<S> = { id: EditorSectionId; label: string; slots: EditorSlotV4<S>[] };

export type EditorModelV4<S> = {
  gender: AvatarGender;
  view: EditorView;
  viewAvailable: boolean;
  views: { view: EditorView; available: boolean; requires: string[] }[];
  faceModel: "presets" | "presets+features";
  sections: EditorSectionV4<S>[];
  counts: { working: number; fixed: number; planned: number };
};

export type ColourStatus = "rendered" | "derived" | "needs-render";
/** How a catalogue colour is realised for a base (engine colour.ts + the published derived layers). */
export type ColourDerivation = {
  slot: "eyeColor" | "hairColor" | "skin";
  gender: AvatarGender;
  id: string;
  value: string;
  status: ColourStatus;
  /** derived and published: the layer the plan draws (drawn by `resolveLayers` like any part) */
  published: boolean;
  note?: string;
};

export interface AvatarEditorExtension<S> {
  /** The editor for a config and a view (input sanitized). Pure; cheap enough to recompute on every change. */
  editor(config: AvatarConfigV1, view: EditorView): EditorModelV4<S>;
  /** Apply an option of the model (sanitized; unknown slot/option → config unchanged). */
  applyOption(config: AvatarConfigV1, slot: EditorSlotId, optionId: string): AvatarConfigV1;
  /** Colour realisation per catalogue target of a slot. */
  colours(gender: AvatarGender, slot: ColourDerivation["slot"]): ColourDerivation[];
}

const METHODS = ["editor", "applyOption", "colours"] as const;

/** The editor extension of an engine, or undefined when the bound adapter does not offer it. */
export function editorExtension<S>(engine: AvatarEnginePort<S>): AvatarEditorExtension<S> | undefined {
  const e = engine as AvatarEnginePort<S> & Partial<AvatarEditorExtension<S>>;
  return METHODS.every((m) => typeof e[m] === "function") ? (e as AvatarEditorExtension<S>) : undefined;
}
