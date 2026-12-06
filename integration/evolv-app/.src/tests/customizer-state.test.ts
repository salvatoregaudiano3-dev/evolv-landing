/**
 * The customisation state on the app's real engine port (adapter behind `@/avatar/engine`) and an in-memory
 * AsyncStorage-shaped storage. Destination: `apps/mobile/src/avatar/customizer-state.test.ts` (vitest).
 */
import { describe, expect, it } from "vitest";

import { createAvatarCustomizer, type KeyValueStorage } from "./customizer-state";
import { avatarEngine } from "./engine";

const memory = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
};

describe("avatar customizer state on the engine port", () => {
  it("the port satisfies the injected engine interface; edits, gender switch, save and reload round-trip", async () => {
    const storage = memory();
    const a = createAvatarCustomizer({ engine: avatarEngine, storage });
    await a.load();
    a.set("hair", "slick");
    a.switchGender("f");
    a.set("hair", "bob");
    expect((await a.save()).ok).toBe(true);
    const b = createAvatarCustomizer({ engine: avatarEngine, storage });
    expect((await b.load()).status).toBe("loaded");
    // first visit of "f" carried the compatible choices of "m" (skin, colours…), then the hair was changed
    expect(b.snapshot().config).toEqual(avatarEngine.sanitize({ ...avatarEngine.defaults("m"), gender: "f", hair: "bob" }).config);
    expect(b.snapshot().looks.m).toEqual({ ...avatarEngine.defaults("m"), hair: "slick" });
    // what the preview draws for the stored look
    const plan = avatarEngine.resolveLayers(b.snapshot().config, "bust", 3);
    expect(plan.status).toBe("ok");
  });
});
