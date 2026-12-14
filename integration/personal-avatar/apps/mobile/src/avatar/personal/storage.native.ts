/**
 * Device adapters. They REUSE the food-scan capture glue already in the app (`services/foodScanPlatform.ts`:
 * picker, re-encoder, cache cleanup; `features/food-scan/sanitiser.ts`: JPEG metadata stripper + independent
 * re-check), so the photo path has one implementation. New expo-file-system API (File / Directory / Paths), as the
 * app uses it. Not unit-tested here (React Native modules): verify on a device (INTEGRATION.md §7).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, File, Paths } from "expo-file-system";
import { base64Decode } from "@evolv/food-scan";

import { photoSanitiser } from "@/features/food-scan/sanitiser";
import { photoPicker, photoProcessor, tempFiles } from "@/services/foodScanPlatform";

import { AvatarError } from "./errors";
import type { AvatarFiles, KeyValue } from "./storage";

export const asyncStorageKV: KeyValue = {
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: (k, v) => AsyncStorage.setItem(k, v),
  removeItem: (k) => AsyncStorage.removeItem(k),
};

const avatarDir = (avatarId: string) => new Directory(Paths.document, "personal-avatar", avatarId);

export const deviceAvatarFiles: AvatarFiles = {
  async save(from, name, avatarId) {
    const dir = avatarDir(avatarId);
    if (!dir.exists) dir.create({ intermediates: true });
    const to = new File(dir, name);
    if (to.exists) to.delete();
    if (/^https:\/\//.test(from)) {
      await File.downloadFileAsync(from, to);
    } else {
      await new File(from).copy(to);
    }
    return to.uri;
  },
  async removeAvatar(avatarId) {
    const dir = avatarDir(avatarId);
    if (dir.exists) dir.delete();
  },
  async remove(uri) {
    // only the app's cache (the prepared photo) is ever deleted here: never a photo of the user's library
    await tempFiles.remove(uri);
  },
};

export type PickedPhoto = { uri: string; w: number; h: number; bytes: number };

/**
 * Camera or library → a clean JPEG in the app's cache: long side 1024, orientation baked in, every EXIF/GPS/XMP/ICC
 * segment stripped and re-checked. The picked file is deleted from the cache once the clean copy exists.
 */
export async function pickAndPreparePhoto(source: "camera" | "library"): Promise<PickedPhoto | { cancelled: true } | { denied: true }> {
  const picked = await photoPicker.pick(source);
  if (picked.kind === "cancelled") return { cancelled: true };
  if (picked.kind === "denied") return { denied: true };
  if (picked.kind !== "picked") throw new AvatarError("provider", { message: "picker unavailable" });
  try {
    const re = await photoProcessor.reencode(picked.uri, { maxSidePx: 1024, quality: 0.9 });
    const clean = photoSanitiser.prepare(re.base64);
    if (!clean.ok || !photoSanitiser.isClean(clean.value.base64)) throw new AvatarError("photo_rejected", { issues: ["unsupported_format"] });
    const out = new File(Paths.cache, `pa_photo_${Date.now()}.jpg`);
    const bytes = base64Decode(clean.value.base64);
    if (!bytes) throw new AvatarError("photo_rejected", { issues: ["unsupported_format"] });
    out.write(bytes);
    if (re.uri) await tempFiles.remove(re.uri);
    return { uri: out.uri, w: clean.value.widthPx, h: clean.value.heightPx, bytes: bytes.length };
  } finally {
    await tempFiles.remove(picked.uri);
  }
}
