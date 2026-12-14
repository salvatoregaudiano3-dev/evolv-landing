/** Small storage seams so the logic is testable without React Native. Adapters for the app: `storage.native.ts`. */
export interface KeyValue {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Files of the personal avatar on the device. */
export interface AvatarFiles {
  /** Downloads (remote) or copies (local) `from` into the avatar folder as `name`; returns the local URI. */
  save(from: string, name: string, avatarId: string): Promise<string>;
  /** Deletes the avatar's folder (idempotent). */
  removeAvatar(avatarId: string): Promise<void>;
  /** Deletes a single file (the photo after generation). Idempotent. */
  remove(uri: string): Promise<void>;
}

export function memoryKeyValue(): KeyValue & { dump(): Record<string, string> } {
  const m = new Map<string, string>();
  return {
    getItem: async (k) => m.get(k) ?? null,
    setItem: async (k, v) => void m.set(k, v),
    removeItem: async (k) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}
