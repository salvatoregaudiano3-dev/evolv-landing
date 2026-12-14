/**
 * The device's personal avatar: one at a time. Subscribable (for `usePersonalAvatar`).
 */
import { parsePersonalAvatar, type PersonalAvatar } from "./types";
import type { AvatarFiles, KeyValue } from "./storage";

const KEY = "evolv.personalAvatar.current.v1";

export class PersonalAvatarStore {
  private current: PersonalAvatar | null = null;
  private loaded = false;
  private listeners = new Set<() => void>();

  constructor(private readonly kv: KeyValue, private readonly files: AvatarFiles) {}

  async load(): Promise<PersonalAvatar | null> {
    if (!this.loaded) {
      let v: unknown = null;
      try {
        const raw = await this.kv.getItem(KEY);
        v = raw ? JSON.parse(raw) : null;
      } catch {
        v = null;
      }
      this.current = parsePersonalAvatar(v);
      this.loaded = true;
      this.emit();
    }
    return this.current;
  }

  get(): PersonalAvatar | null {
    return this.current;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  /** Makes `avatar` the current one; the previous one's files are deleted (regenerate = replace). */
  async set(avatar: PersonalAvatar): Promise<void> {
    const prev = this.current;
    await this.kv.setItem(KEY, JSON.stringify(avatar));
    this.current = avatar;
    this.loaded = true;
    this.emit();
    if (prev && prev.id !== avatar.id && prev.source === "generated") await this.files.removeAvatar(prev.id);
  }

  /** "Elimina avatar": record and files gone; the catalog avatar (if any) is shown again. */
  async delete(): Promise<void> {
    const prev = this.current;
    await this.kv.removeItem(KEY);
    this.current = null;
    this.loaded = true;
    this.emit();
    if (prev && prev.source === "generated") await this.files.removeAvatar(prev.id);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }
}
