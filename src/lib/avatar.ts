export type HairStyle = "wavy" | "slick" | "fade" | "curly" | "bun";
export type Accessory = "watch" | "chain" | "glasses";

export type AvatarConfig = {
  hair: HairStyle;
  hairColor: string;
  face: "oval" | "square" | "angular";
  eyes: string;
  beard: "none" | "stubble" | "short" | "full";
  skin: string;
  build: "lean" | "athletic" | "strong";
  outfit: "tee" | "hoodie" | "tank";
  outfitColor: string;
  accessories: Accessory[];
};

export const DEFAULT_AVATAR: AvatarConfig = {
  hair: "wavy",
  hairColor: "#3B2418",
  face: "oval",
  eyes: "#4A2E1F",
  beard: "stubble",
  skin: "#C99A78",
  build: "athletic",
  outfit: "tee",
  outfitColor: "#141416",
  accessories: [],
};

export const HAIR_STYLES: { id: HairStyle; label: string }[] = [
  { id: "wavy", label: "Textured waves" },
  { id: "slick", label: "Slick back" },
  { id: "fade", label: "Crop fade" },
  { id: "curly", label: "Curls" },
  { id: "bun", label: "Top knot" },
];

export const HAIR_COLORS = [
  { value: "#151515", label: "Black" },
  { value: "#3B2418", label: "Dark brown" },
  { value: "#6B4A35", label: "Chestnut" },
  { value: "#CDAE82", label: "Sand blonde" },
  { value: "#A9A9A6", label: "Silver" },
];

export const SKIN_TONES = [
  { value: "#F1D3BC", label: "Tone 1" },
  { value: "#E0B591", label: "Tone 2" },
  { value: "#C99A78", label: "Tone 3" },
  { value: "#A8754F", label: "Tone 4" },
  { value: "#7D5236", label: "Tone 5" },
  { value: "#563726", label: "Tone 6" },
];

export const EYE_COLORS = [
  { value: "#4A2E1F", label: "Brown" },
  { value: "#6B5A2E", label: "Hazel" },
  { value: "#3F5F3A", label: "Green" },
  { value: "#3D5A78", label: "Blue" },
  { value: "#6E7377", label: "Grey" },
];

export const OUTFIT_COLORS = [
  { value: "#141416", label: "Black" },
  { value: "#2A2B2E", label: "Anthracite" },
  { value: "#E9E3D8", label: "Ivory" },
  { value: "#3A3F33", label: "Olive" },
];

export type CategoryId = "hair" | "face" | "eyes" | "beard" | "skin" | "body" | "clothing" | "accessories";

export const CATEGORIES: { id: CategoryId; label: string; view: "bust" | "full" }[] = [
  { id: "hair", label: "Hair", view: "bust" },
  { id: "face", label: "Face", view: "bust" },
  { id: "eyes", label: "Eyes", view: "bust" },
  { id: "beard", label: "Beard", view: "bust" },
  { id: "skin", label: "Skin tone", view: "bust" },
  { id: "body", label: "Body", view: "full" },
  { id: "clothing", label: "Clothing", view: "full" },
  { id: "accessories", label: "Accessories", view: "full" },
];

export function toggleAccessory(list: Accessory[], a: Accessory): Accessory[] {
  return list.includes(a) ? list.filter((x) => x !== a) : [...list, a];
}
