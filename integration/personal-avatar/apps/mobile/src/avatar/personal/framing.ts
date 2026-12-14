/**
 * Framing of a personal avatar in a box (pure math, tested). The image is drawn at (left, top, width, height) inside
 * a container of (boxW, boxH) with overflow hidden:
 * - face: a square around the face box of the bust (round crop in headers, lists, widgets);
 * - bust: fills the width, anchored so the top of the figure sits a small margin under the top edge (the bust runs
 *   off the bottom, as the catalog bust does on AvatarStage);
 * - full: the whole figure fits (contain) and stands on the bottom edge.
 */
import type { PersonalAvatar, PersonalAvatarView, PersonalImage } from "./types";

export type Placement = { image: PersonalImage; left: number; top: number; width: number; height: number; faceBottom: number };

/** Height / width of each view's frame, for callers that size by width. */
export const PERSONAL_ASPECT: Record<PersonalAvatarView, number> = { face: 1, bust: 1.25, full: 2 };

export function placePersonal(avatar: PersonalAvatar, view: PersonalAvatarView, boxW: number, boxH: number): Placement {
  if (view === "full") {
    const img = avatar.full;
    const [fx, fy, fw, fh] = img.figure;
    const s = Math.min(boxW / (img.w * fw * 1.08), boxH / (img.h * fh * 1.04));
    const width = img.w * s;
    const height = img.h * s;
    const left = boxW / 2 - (fx + fw / 2) * width;
    const top = boxH - (fy + fh) * height - boxH * 0.01;
    const faceBottom = img.face ? (top + (img.face[1] + img.face[3]) * height) / boxH : 0.2;
    return { image: img, left, top, width, height, faceBottom };
  }
  const img = avatar.bust;
  if (view === "face") {
    const [x, y, w, h] = img.face ?? [0.3, 0.15, 0.4, 0.45];
    const side = Math.max(w * img.w, h * img.h) * 1.7; // face + hair + a little neck
    const s = boxW / side;
    const width = img.w * s;
    const height = img.h * s;
    const cx = (x + w / 2) * width;
    const cy = (y + h * 0.42) * height;
    return { image: img, left: boxW / 2 - cx, top: boxH / 2 - cy, width, height, faceBottom: 0.8 };
  }
  const s = boxW / img.w;
  const width = boxW;
  const height = img.h * s;
  const top = boxH * 0.04 - img.figure[1] * height;
  const faceBottom = img.face ? (top + (img.face[1] + img.face[3]) * height) / boxH : 0.47;
  return { image: img, left: 0, top, width, height, faceBottom };
}
