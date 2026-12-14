/**
 * Photo quality check. The full check (face detection, sharpness, light, framing) runs on the backend with the same
 * thresholds as scripts/avatar/personal/personal_avatar.py `check`; it answers 422 + issues. On the device, before
 * any upload, only what is known without a face detector: size, format, file size. `evaluateMetrics` is the shared
 * rule set, used by the demo flow and tests.
 */
import type { PhotoIssue } from "./errors";

export const PHOTO_RULES = {
  minSide: 512,
  maxBytes: 15 * 1024 * 1024,
  minFaceWidthShare: 0.16,
  minSharpness: 40, // Laplacian variance on the face
  minFaceLuma: 60,
  maxFaceLuma: 215,
  maxYaw: 0.35,
} as const;

export type PhotoMetrics = {
  w: number;
  h: number;
  bytes?: number;
  mime?: string;
  faces?: number;
  faceWidthShare?: number;
  sharpness?: number;
  faceLuma?: number;
  yaw?: number;
  faceCut?: boolean;
};

export function evaluateMetrics(m: PhotoMetrics): { ok: boolean; issues: PhotoIssue[] } {
  const issues: PhotoIssue[] = [];
  if (m.mime && !/^image\/(jpeg|png|heic|heif|webp)$/.test(m.mime)) issues.push("unsupported_format");
  if (m.bytes !== undefined && m.bytes > PHOTO_RULES.maxBytes) issues.push("too_large");
  if (Math.min(m.w, m.h) < PHOTO_RULES.minSide) issues.push("low_resolution");
  if (m.faces !== undefined) {
    if (m.faces === 0) issues.push("no_face");
    if (m.faces > 1) issues.push("multiple_faces");
  }
  if (m.faceWidthShare !== undefined && m.faceWidthShare < PHOTO_RULES.minFaceWidthShare) issues.push("face_too_small");
  if (m.sharpness !== undefined && m.sharpness < PHOTO_RULES.minSharpness) issues.push("blurry");
  if (m.faceLuma !== undefined) {
    if (m.faceLuma < PHOTO_RULES.minFaceLuma) issues.push("too_dark");
    else if (m.faceLuma > PHOTO_RULES.maxFaceLuma) issues.push("overexposed");
  }
  if (m.yaw !== undefined && Math.abs(m.yaw) > PHOTO_RULES.maxYaw) issues.push("not_frontal");
  if (m.faceCut) issues.push("face_cut");
  return { ok: issues.length === 0, issues };
}
