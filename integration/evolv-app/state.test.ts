/**
 * integration/evolv-app/state.ts against the REAL landing engine (sanitize, defaults, documents), with an
 * in-memory AsyncStorage-shaped storage. Runs under `node --test --experimental-strip-types` (npm test).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, fromJSON, sanitize, toJSON, type AvatarConfig } from "../../src/avatar-engine/index.ts";
import { createAvatarCustomizer, ENVELOPE_SCHEMA, type CustomizerEngine, type KeyValueStorage } from "./state.ts";

const engine: CustomizerEngine<AvatarConfig> = {
  defaults: (g) => ({ ...DEFAULTS[g], accessories: [...DEFAULTS[g].accessories] }),
  sanitize,
  toDocument: (c) => JSON.parse(toJSON(c)),
  fromDocument: (doc) => {
    let text: string;
    try {
      text = JSON.stringify(doc);
    } catch {
      return { ok: false, error: { message: "not a document" } };
    }
    const r = fromJSON(text ?? "");
    return "error" in r ? { ok: false, error: { message: r.error } } : { ok: true, value: r };
  },
};

function memory(initial?: string): KeyValueStorage & { data: Map<string, string>; writes: number } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(ENVELOPE_SCHEMA, initial);
  const s = {
    data,
    writes: 0,
    getItem: async (k: string) => data.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      s.writes++;
      data.set(k, v);
    },
  };
  return s;
}

test("empty storage: defaults, clean; changes are sanitised, dirty, undoable", async () => {
  const c = createAvatarCustomizer({ engine, storage: memory() });
  assert.deepEqual(await c.load(), { status: "empty", warnings: [] });
  assert.deepEqual(c.snapshot().config, DEFAULTS.m);
  assert.equal(c.snapshot().dirty, false);
  c.set("hair", "slick");
  assert.equal(c.snapshot().config.hair, "slick");
  assert.equal(c.snapshot().dirty, true);
  c.set("hair", "__nope__");
  assert.equal(c.snapshot().config.hair, DEFAULTS.m.hair);
  assert.equal(c.snapshot().warnings.length, 1);
  assert.equal(c.undo(), true);
  assert.equal(c.snapshot().config.hair, "slick");
  assert.equal(c.undo(), true);
  assert.equal(c.snapshot().dirty, false);
  assert.equal(c.undo(), false);
});

test("no-op changes add no undo step; history is bounded", async () => {
  const c = createAvatarCustomizer({ engine, storage: memory(), historyLimit: 2 });
  c.set("hair", DEFAULTS.m.hair);
  assert.equal(c.snapshot().canUndo, false);
  c.set("hair", "slick");
  c.set("hair", "buzz");
  c.set("hair", "curls");
  assert.equal(c.undo(), true);
  assert.equal(c.undo(), true);
  assert.equal(c.undo(), false);
  assert.equal(c.snapshot().config.hair, "slick");
});

test("save, then load in a new instance restores both genders and the active one", async () => {
  const storage = memory();
  const a = createAvatarCustomizer({ engine, storage });
  await a.load();
  a.apply({ hair: "slick", beard: "short", topColor: "#ff0000" });
  a.switchGender("f");
  a.set("hair", "bob");
  assert.deepEqual(await a.save(), { ok: true });
  assert.equal(a.snapshot().dirty, false);
  const b = createAvatarCustomizer({ engine, storage });
  assert.equal((await b.load()).status, "loaded");
  const s = b.snapshot();
  assert.equal(s.gender, "f");
  assert.equal(s.config.hair, "bob");
  assert.equal(s.looks.m?.hair, "slick");
  assert.equal(s.looks.m?.topColor, "#FF0000");
  assert.equal(s.dirty, false);
});

test("gender switch keeps each gender's own look; first visit carries compatible choices", async () => {
  const c = createAvatarCustomizer({ engine, storage: memory() });
  c.apply({ hair: "long", beard: "full", skin: "#8D5524" });
  c.switchGender("f");
  const f = c.snapshot().config;
  assert.equal(f.gender, "f");
  assert.equal(f.hair, "long"); // valid for both
  assert.equal(f.beard, "none"); // never for f
  assert.equal(f.skin, "#8D5524");
  c.set("hair", "bun");
  c.switchGender("m");
  assert.equal(c.snapshot().config.beard, "full");
  assert.equal(c.snapshot().config.hair, "long");
  c.switchGender("f");
  assert.equal(c.snapshot().config.hair, "bun");
  c.undo();
  assert.equal(c.snapshot().gender, "m");
});

test("accessories toggle", async () => {
  const c = createAvatarCustomizer({ engine, storage: memory() });
  c.toggleAccessory("glasses");
  assert.ok(c.snapshot().config.accessories.includes("glasses"));
  c.toggleAccessory("glasses");
  assert.ok(!c.snapshot().config.accessories.includes("glasses"));
  c.toggleAccessory("__nope__");
  assert.ok(!c.snapshot().config.accessories.includes("__nope__"));
});

test("restore discards unsaved changes", async () => {
  const storage = memory();
  const c = createAvatarCustomizer({ engine, storage });
  c.set("hair", "slick");
  await c.save();
  c.set("hair", "buzz");
  assert.equal(c.snapshot().dirty, true);
  await c.restore();
  assert.equal(c.snapshot().config.hair, "slick");
  assert.equal(c.snapshot().dirty, false);
  assert.equal(c.snapshot().canUndo, false);
});

test("migration: a bare evolv.avatar document (landing export) becomes an envelope and is dirty until saved", async () => {
  const storage = memory(toJSON({ ...DEFAULTS.f, hair: "bob" }));
  const c = createAvatarCustomizer({ engine, storage });
  const r = await c.load();
  assert.equal(r.status, "migrated");
  assert.equal(c.snapshot().gender, "f");
  assert.equal(c.snapshot().config.hair, "bob");
  assert.equal(c.snapshot().dirty, true);
  await c.save();
  assert.equal(JSON.parse(storage.data.get(ENVELOPE_SCHEMA) ?? "{}").version, 1);
});

test("migration hook: a future version is upgraded by the injected step; newer data is never overwritten", async () => {
  const v1 = memory();
  const a = createAvatarCustomizer({ engine, storage: v1 });
  a.set("hair", "slick");
  await a.save();
  const v2text = JSON.stringify({ ...JSON.parse(v1.data.get(ENVELOPE_SCHEMA) ?? "{}"), version: 2, extra: true });
  const newer = memory(v2text);
  const b = createAvatarCustomizer({ engine, storage: newer });
  assert.equal((await b.load()).status, "newer");
  assert.equal(b.snapshot().readOnly, true);
  b.set("hair", "buzz");
  assert.deepEqual(await b.save(), { ok: false, reason: "read-only", message: "stored avatar state is newer than this app" });
  assert.equal(newer.data.get(ENVELOPE_SCHEMA), v2text);
  assert.equal(newer.writes, 0);
  // an injected migration, keyed by the version it reads, upgrades an older shape (here a hypothetical "-1")
  const legacy = memory(JSON.stringify({ schema: ENVELOPE_SCHEMA, version: -1, look: { ...DEFAULTS.m, hair: "buzz" } }));
  const c = createAvatarCustomizer({
    engine,
    storage: legacy,
    migrations: { [-1]: (old) => ({ schema: ENVELOPE_SCHEMA, version: 1, gender: "m", documents: { m: JSON.parse(toJSON((old as { look: AvatarConfig }).look)) } }) },
  });
  assert.equal((await c.load()).status, "migrated");
  assert.equal(c.snapshot().config.hair, "buzz");
});

test("corrupt or repaired storage: never throws, reports, and repairs through the engine", async () => {
  for (const bad of ["not json", JSON.stringify({ hello: 1 }), JSON.stringify({ schema: ENVELOPE_SCHEMA, version: 0.5 })]) {
    const c = createAvatarCustomizer({ engine, storage: memory(bad) });
    const r = await c.load();
    assert.equal(r.status, "corrupt", bad);
    assert.deepEqual(c.snapshot().config, DEFAULTS.m);
  }
  const doc = JSON.parse(toJSON(DEFAULTS.m));
  doc.avatar.hair = "mohawk";
  const c = createAvatarCustomizer({ engine, storage: memory(JSON.stringify({ schema: ENVELOPE_SCHEMA, version: 1, gender: "m", documents: { m: doc, f: { schema: "other" } } })) });
  const r = await c.load();
  assert.equal(r.status, "repaired");
  assert.equal(c.snapshot().config.hair, DEFAULTS.m.hair);
  assert.equal(c.snapshot().looks.f, undefined);
  assert.equal(c.snapshot().dirty, true);
});

test("storage errors are reported, not thrown", async () => {
  const failing: KeyValueStorage = { getItem: async () => Promise.reject(new Error("disk")), setItem: async () => Promise.reject(new Error("full")) };
  const c = createAvatarCustomizer({ engine, storage: failing });
  assert.equal((await c.load()).status, "storage-error");
  c.set("hair", "slick");
  const r = await c.save();
  assert.deepEqual(r, { ok: false, reason: "storage-error", message: "full" });
  assert.equal(c.snapshot().dirty, true);
});

test("subscribers see every change; reset goes back to defaults in one undo step", async () => {
  const c = createAvatarCustomizer({ engine, storage: memory() });
  const seen: string[] = [];
  const off = c.subscribe((s) => seen.push(s.config.hair));
  c.set("hair", "slick");
  c.reset();
  assert.deepEqual(seen, ["slick", DEFAULTS.m.hair]);
  c.undo();
  assert.equal(c.snapshot().config.hair, "slick");
  off();
  c.set("hair", "buzz");
  assert.equal(seen.length, 3);
  // stable between changes (useSyncExternalStore), new after one
  const s1 = c.snapshot();
  assert.equal(c.snapshot(), s1);
  c.set("hair", "slick");
  assert.notEqual(c.snapshot(), s1);
});
