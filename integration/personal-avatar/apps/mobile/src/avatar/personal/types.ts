/**
 * Personal AI Avatar: the user's own avatar, generated from one photo (bust + full figure, transparent PNG/WebP).
 * It is NOT a catalog avatar: no layers, no builds, no option ids. The catalog engine stays untouched; a personal
 * avatar is drawn by `PersonalAvatarImage` (see `components/avatar/personal`).
 *
 * Stored ON THE DEVICE only (AsyncStorage record + files in the app's document directory): nothing of it goes into
 * the synced `AvatarDocument` and nothing is written to the remote database.
 */
export const PERSONAL_AVATAR_SCHEMA = "evolv.personal-avatar" as const;
export const PERSONAL_AVATAR_VERSION = 1 as const;

/** [x, y, w, h] as shares (0..1) of the image. */
export type Box = readonly [number, number, number, number];

export type PersonalImage = {
  /** Local file URI (file://…), or a bundled module id (demo mode). */
  uri: string | number;
  w: number;
  h: number;
  /** Box of the figure (alpha > 0). */
  figure: Box;
  /** Box of the face, when the pipeline found it: frames the round "face" view and keeps overlays off the face. */
  face?: Box;
};

export type PersonalAvatar = {
  schema: typeof PERSONAL_AVATAR_SCHEMA;
  version: typeof PERSONAL_AVATAR_VERSION;
  id: string;
  /** "demo": one of the six bundled demo avatars. "generated": made from the user's photo by a provider. */
  source: "demo" | "generated";
  /** Provider id that made it ("demo", "remote:<name>"). */
  provider: string;
  createdAt: string;
  /** "neutral": no build was given (default; nothing is inferred from the face). "declared": the user stated one. */
  build: "neutral" | "declared";
  bust: PersonalImage;
  full: PersonalImage;
};

export type PersonalAvatarView = "face" | "bust" | "full";

const isBox = (v: unknown): v is Box =>
  Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1.0001);

function parseImage(v: unknown): PersonalImage | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!(typeof o.uri === "string" || typeof o.uri === "number")) return null;
  if (typeof o.w !== "number" || typeof o.h !== "number" || o.w <= 0 || o.h <= 0) return null;
  if (!isBox(o.figure)) return null;
  if (o.face !== undefined && !isBox(o.face)) return null;
  return { uri: o.uri, w: o.w, h: o.h, figure: o.figure, ...(o.face ? { face: o.face as Box } : {}) };
}

/** Structural check at the storage boundary. Anything else (older/newer/garbled) reads as "no personal avatar". */
export function parsePersonalAvatar(v: unknown): PersonalAvatar | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.schema !== PERSONAL_AVATAR_SCHEMA || o.version !== PERSONAL_AVATAR_VERSION) return null;
  if (typeof o.id !== "string" || !o.id || typeof o.provider !== "string" || typeof o.createdAt !== "string") return null;
  if (o.source !== "demo" && o.source !== "generated") return null;
  if (o.build !== "neutral" && o.build !== "declared") return null;
  const bust = parseImage(o.bust);
  const full = parseImage(o.full);
  if (!bust || !full) return null;
  return { schema: PERSONAL_AVATAR_SCHEMA, version: PERSONAL_AVATAR_VERSION, id: o.id, source: o.source, provider: o.provider, createdAt: o.createdAt, build: o.build, bust, full };
}

/**
 * The pipeline's `avatar.json` (scripts/avatar/personal/personal_avatar.py `finish`) → images of a PersonalAvatar,
 * with the URIs the app stored the files at.
 */
export function imagesFromManifest(manifest: unknown, uris: { bust: string | number; full: string | number }): { bust: PersonalImage; full: PersonalImage } | null {
  if (typeof manifest !== "object" || manifest === null) return null;
  const m = manifest as Record<string, unknown>;
  if (m.schema !== PERSONAL_AVATAR_SCHEMA || m.version !== 1) return null;
  const pick = (k: "bust" | "full") => parseImage({ ...(m[k] as object), uri: uris[k] });
  const bust = pick("bust");
  const full = pick("full");
  return bust && full ? { bust, full } : null;
}
