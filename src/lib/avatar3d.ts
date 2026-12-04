/**
 * Avatar Studio v0.2 — catalogue of the real-time 3D characters.
 *
 * Source assets: Microsoft Rocketbox avatar library (MIT licence, © 2020 Microsoft),
 * converted FBX → glTF binary, meshopt-compressed, WebP textures at 1024 px.
 * See ASSET_REQUIREMENTS.md for the pipeline and public/avatar/3d/LICENSE-Microsoft-Rocketbox.txt.
 *
 * What a character preset is: one complete, hand-made human (face, hairstyle, skin, build and
 * outfit are baked together in the source asset). They are NOT independent sliders — the
 * modular pipeline (separate face/body morphs, hair, clothes) is the v0.3 work item.
 */

export type Gender = "male" | "female";

export type Character = {
  id: string;
  gender: Gender;
  /** Short label shown under the thumbnail. */
  label: string;
  /** One-line description of the baked look, so the user knows what the preset changes. */
  look: string;
  src: string;
  thumb: string;
  /** Characters whose hair is painted into the head texture have no separate hair mesh to recolour. */
  hairMesh: boolean;
  /** Source asset name in the Rocketbox library, for traceability. */
  source: string;
};

export const CHARACTERS: Character[] = [
  { id: "m-kai", gender: "male", label: "Kai", look: "Short black hair · graphic tee · jeans", src: "/avatar/3d/m-kai.glb", thumb: "/avatar/3d/thumbs/m-kai.webp", hairMesh: true, source: "Male_Adult_09" },
  { id: "m-dre", gender: "male", label: "Dre", look: "Curly hair · dark jacket · cargo", src: "/avatar/3d/m-dre.glb", thumb: "/avatar/3d/thumbs/m-dre.webp", hairMesh: true, source: "Male_Adult_04" },
  { id: "m-luca", gender: "male", label: "Luca", look: "Buzz cut · dark shirt · jeans", src: "/avatar/3d/m-luca.glb", thumb: "/avatar/3d/thumbs/m-luca.webp", hairMesh: false, source: "Male_Adult_11" },
  { id: "m-marco", gender: "male", label: "Marco", look: "Short hair · tweed blazer · jeans", src: "/avatar/3d/m-marco.glb", thumb: "/avatar/3d/thumbs/m-marco.webp", hairMesh: true, source: "Male_Adult_07" },
  { id: "f-sofia", gender: "female", label: "Sofia", look: "Long brown hair · grey tee · jeans", src: "/avatar/3d/f-sofia.glb", thumb: "/avatar/3d/thumbs/f-sofia.webp", hairMesh: true, source: "Female_Adult_08" },
  { id: "f-elin", gender: "female", label: "Elin", look: "Blonde pixie crop · grey vest · jeans", src: "/avatar/3d/f-elin.glb", thumb: "/avatar/3d/thumbs/f-elin.webp", hairMesh: true, source: "Female_Adult_13" },
  { id: "f-mei", gender: "female", label: "Mei", look: "Dark bob · black hoodie · shorts", src: "/avatar/3d/f-mei.glb", thumb: "/avatar/3d/thumbs/f-mei.webp", hairMesh: true, source: "Female_Adult_12" },
  { id: "f-amara", gender: "female", label: "Amara", look: "Natural curls · patterned dress", src: "/avatar/3d/f-amara.glb", thumb: "/avatar/3d/thumbs/f-amara.webp", hairMesh: true, source: "Female_Party_02" },
];

/** `null` = keep the hair colour painted in the original texture. */
export const HAIR_TINTS: { value: string | null; label: string }[] = [
  { value: null, label: "Natural" },
  { value: "#141210", label: "Black" },
  { value: "#3B2418", label: "Dark brown" },
  { value: "#7A4E30", label: "Chestnut" },
  { value: "#D2B07E", label: "Sand blonde" },
  { value: "#B8B6B0", label: "Silver" },
];

export type StudioState = {
  gender: Gender;
  character: string;
  hairTint: string | null;
  view: "full" | "face";
};

export const DEFAULT_STUDIO: StudioState = { gender: "male", character: "m-kai", hairTint: null, view: "full" };

export function charactersFor(gender: Gender): Character[] {
  return CHARACTERS.filter((c) => c.gender === gender);
}

export function getCharacter(id: string): Character {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

/** Switching gender keeps the slot index (2nd male → 2nd female) so the toggle feels symmetrical. */
export function switchGender(state: StudioState, gender: Gender): StudioState {
  if (state.gender === gender) return state;
  const from = charactersFor(state.gender).findIndex((c) => c.id === state.character);
  const to = charactersFor(gender);
  return { ...state, gender, character: to[Math.max(0, from)]?.id ?? to[0].id };
}

/** Customisation features that need the modular pipeline — shown honestly as "not yet". */
export const PLANNED_FEATURES = ["Face shape", "Eye colour", "Beard", "Body build", "Clothing", "Accessories"] as const;
