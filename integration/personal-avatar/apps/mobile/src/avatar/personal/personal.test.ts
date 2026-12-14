import { describe, expect, it } from "vitest";

import { AvatarError } from "./errors";
import { evaluateMetrics } from "./photoCheck";
import { PersonalAvatarGenerator } from "./generator";
import { resolvePersonalAvatarConfig } from "./flags";
import { isCatalogFieldEditable, CATALOG_FIELDS } from "./compat";
import { placePersonal } from "./framing";
import type { AvatarProvider, GenerationInput, ProviderJobState } from "./provider";
import { createDemoProvider, type DemoAvatar } from "./providers/demo";
import { disabledProvider } from "./providers/disabled";
import { createRemoteProvider } from "./providers/remote";
import { UsageLimiter } from "./quota";
import { memoryKeyValue, type AvatarFiles } from "./storage";
import { PersonalAvatarStore } from "./store";
import { imagesFromManifest, parsePersonalAvatar, type PersonalImage } from "./types";

const img = (uri: string | number, face = true): PersonalImage => ({ uri, w: 1024, h: 1024, figure: [0.1, 0.05, 0.8, 0.95], ...(face ? { face: [0.35, 0.2, 0.3, 0.35] as const } : {}) });
const DEMO: DemoAvatar[] = [1, 2].map((n) => ({ id: `id${n}`, label: `Demo ${n}`, photo: 100 + n, bust: img(200 + n), full: { ...img(300 + n), w: 768, h: 1536 } }));
const consent = { given: true as const, at: "2026-12-14T00:00:00Z", textVersion: "t" };
const input = (over: Partial<GenerationInput> = {}): GenerationInput => ({ photo: { uri: "file:///cache/p.jpg", w: 768, h: 1024 }, consent, ...over });

function fakeFiles() {
  const log: string[] = [];
  const files: AvatarFiles = {
    save: async (from, name, id) => (log.push(`save ${from} ${id}/${name}`), `file:///doc/${id}/${name}`),
    removeAvatar: async (id) => void log.push(`rmAvatar ${id}`),
    remove: async (uri) => void log.push(`rm ${uri}`),
  };
  return { files, log };
}

/** Fake clock: sleep advances time instantly. */
function clock() {
  let t = 1_000_000;
  return { now: () => t, sleep: async (ms: number, signal: AbortSignal) => { if (signal.aborted) throw new AvatarError("cancelled"); t += ms; }, advance: (ms: number) => (t += ms) };
}

function setup(provider: AvatarProvider, opts: { timeoutMs?: number; realSleep?: boolean } = {}) {
  const kv = memoryKeyValue();
  const { files, log } = fakeFiles();
  const store = new PersonalAvatarStore(kv, files);
  const limiter = new UsageLimiter(kv, { perDay: 3, perMonth: 10, cooldownMs: 30_000 });
  const c = clock();
  let n = 0;
  const gen = new PersonalAvatarGenerator({ provider, store, files, limiter, now: c.now, newId: () => `av${++n}`, ...(opts.realSleep ? { pollMs: 5 } : { sleep: c.sleep, pollMs: 1000 }), ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}) });
  return { gen, store, limiter, kv, log, c };
}

/** A scripted remote-like provider. */
function scripted(states: (ProviderJobState | Error)[], opts: { submitErrors?: Error[]; commercial?: boolean } = {}) {
  const calls: string[] = [];
  const submitErrors = [...(opts.submitErrors ?? [])];
  let i = 0;
  const p: AvatarProvider = {
    id: "remote:test",
    capabilities: { commercial: opts.commercial ?? true, deletesPhoto: true, typicalMs: 1000 },
    submit: async () => {
      calls.push("submit");
      const e = submitErrors.shift();
      if (e) throw e;
      return { jobId: "j1" };
    },
    poll: async () => {
      calls.push("poll");
      const s = states[Math.min(i++, states.length - 1)]!;
      if (s instanceof Error) throw s;
      return s;
    },
    cancel: async () => void calls.push("cancel"),
    purge: async () => void calls.push("purge"),
  };
  return { p, calls };
}

const done: ProviderJobState = { jobId: "j1", phase: "done", result: { bust: img("https://x/b.webp"), full: img("https://x/f.webp"), build: "neutral" } };

describe("flags", () => {
  it("is off by default and never remote without authorization", () => {
    expect(resolvePersonalAvatarConfig({}).provider).toBe("disabled");
    expect(resolvePersonalAvatarConfig({ EXPO_PUBLIC_PERSONAL_AVATAR: "1" }).provider).toBe("demo");
    expect(resolvePersonalAvatarConfig({ EXPO_PUBLIC_PERSONAL_AVATAR: "1", EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER: "remote", EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT: "https://api.x" }).provider).toBe("disabled");
    expect(resolvePersonalAvatarConfig({ EXPO_PUBLIC_PERSONAL_AVATAR: "1", EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER: "remote", EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED: "1", EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT: "http://api.x" }).provider).toBe("disabled");
    expect(resolvePersonalAvatarConfig({ EXPO_PUBLIC_PERSONAL_AVATAR: "1", EXPO_PUBLIC_PERSONAL_AVATAR_PROVIDER: "remote", EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED: "1", EXPO_PUBLIC_PERSONAL_AVATAR_ENDPOINT: "https://api.x" }).provider).toBe("remote");
  });
});

describe("generator", () => {
  it("demo: runs the phases, stores the avatar, deletes the photo, counts no quota", async () => {
    const c0 = clock();
    const demo = createDemoProvider(DEMO, { durationMs: 6000, now: c0.now });
    const kv = memoryKeyValue();
    const { files, log } = fakeFiles();
    const store = new PersonalAvatarStore(kv, files);
    const limiter = new UsageLimiter(kv);
    const phases: string[] = [];
    const gen = new PersonalAvatarGenerator({ provider: demo, store, files, limiter, now: c0.now, sleep: c0.sleep, newId: () => "av1", pollMs: 1000 });
    gen.subscribe(() => phases.push(gen.snapshot().phase));
    const av = await gen.start(input({ demoId: "id2" }));
    expect(av.source).toBe("demo");
    expect(av.bust.uri).toBe(202);
    expect(store.get()?.id).toBe("av1");
    expect(phases).toEqual(expect.arrayContaining(["queued", "checking", "generating_bust", "generating_full", "done"]));
    expect(log).toContain("rm file:///cache/p.jpg");
    expect((await limiter.check(c0.now())).ok).toBe(true);
    expect(kv.dump()["evolv.personalAvatar.usage.v1"]).toBeUndefined();
  });

  it("remote: downloads the images, purges the provider copy, counts quota", async () => {
    const { p, calls } = scripted([{ jobId: "j1", phase: "generating_bust", progress: 0.3 }, done]);
    const { gen, store, log, kv } = setup(p);
    const av = await gen.start(input());
    expect(av.source).toBe("generated");
    expect(av.bust.uri).toBe("file:///doc/av1/bust.webp");
    expect(log).toEqual(expect.arrayContaining(["save https://x/b.webp av1/bust.webp", "save https://x/f.webp av1/full.webp", "rm file:///cache/p.jpg"]));
    expect(calls).toContain("purge");
    expect(store.get()?.id).toBe("av1");
    expect(JSON.parse(kv.dump()["evolv.personalAvatar.usage.v1"]!)).toHaveLength(1);
  });

  it("refuses without consent and still deletes the photo", async () => {
    const { p } = scripted([done]);
    const { gen, log } = setup(p);
    await expect(gen.start(input({ consent: { given: false } as never }))).rejects.toMatchObject({ code: "consent_required" });
    expect(log).toContain("rm file:///cache/p.jpg");
  });

  it("disabled provider: 'disabled' error, nothing stored", async () => {
    const { gen, store } = setup(disabledProvider);
    await expect(gen.start(input())).rejects.toMatchObject({ code: "disabled" });
    expect(store.get()).toBeNull();
    expect(gen.snapshot().phase).toBe("failed");
  });

  it("retries transient errors with backoff, then succeeds", async () => {
    const { p, calls } = scripted([new AvatarError("network"), done], { submitErrors: [new AvatarError("network"), new AvatarError("provider", { retryable: true })] });
    const { gen } = setup(p);
    await gen.start(input());
    expect(calls.filter((c) => c === "submit")).toHaveLength(3);
  });

  it("gives up after maxRetries on a persistent network error", async () => {
    const { p } = scripted([done], { submitErrors: Array.from({ length: 10 }, () => new AvatarError("network")) });
    const { gen } = setup(p);
    await expect(gen.start(input())).rejects.toMatchObject({ code: "network" });
  });

  it("photo rejected by the backend carries the issues", async () => {
    const { p } = scripted([{ jobId: "j1", phase: "failed", error: { code: "photo_rejected", retryable: false, issues: ["blurry", "too_dark"] } }]);
    const { gen } = setup(p);
    await expect(gen.start(input())).rejects.toMatchObject({ code: "photo_rejected", issues: ["blurry", "too_dark"] });
  });

  it("times out, cancels the provider job", async () => {
    const { p, calls } = scripted([{ jobId: "j1", phase: "generating_full" }]);
    const { gen } = setup(p, { timeoutMs: 5000 });
    await expect(gen.start(input())).rejects.toMatchObject({ code: "timeout" });
    expect(calls).toContain("cancel");
  });

  it("cancel(): stops polling, tells the provider, deletes the photo", async () => {
    const { p, calls } = scripted([{ jobId: "j1", phase: "generating_bust" }]);
    const { gen, log, store } = setup(p, { realSleep: true });
    const run = gen.start(input());
    run.catch(() => undefined);
    await new Promise((r) => setTimeout(r, 20));
    await gen.cancel();
    await expect(run).rejects.toMatchObject({ code: "cancelled" });
    expect(calls).toContain("cancel");
    expect(gen.snapshot().phase).toBe("cancelled");
    expect(store.get()).toBeNull();
    expect(log).toContain("rm file:///cache/p.jpg");
  });

  it("one job at a time", async () => {
    const { p } = scripted([{ jobId: "j1", phase: "generating_bust" }]);
    const { gen } = setup(p, { realSleep: true });
    const run = gen.start(input());
    run.catch(() => undefined);
    await expect(gen.start(input())).rejects.toMatchObject({ code: "busy" });
    await gen.cancel();
    await run.catch(() => undefined);
  });

  it("rate limits: daily cap and cooldown; a refused submit is not counted", async () => {
    const { p } = scripted([done]);
    const { gen, c, limiter } = setup(p);
    await gen.start(input());
    await expect(gen.start(input())).rejects.toMatchObject({ code: "rate_limited" }); // cooldown
    c.advance(31_000);
    await gen.start(input());
    c.advance(31_000);
    await gen.start(input());
    c.advance(31_000);
    const e = await gen.start(input()).catch((x) => x);
    expect(e).toMatchObject({ code: "rate_limited" });
    expect(e.retryAfterMs).toBeGreaterThan(0);
    c.advance(86_400_000);
    expect((await limiter.check(c.now())).ok).toBe(true);
  });

  it("regenerate replaces the avatar and deletes the previous files; delete removes everything", async () => {
    const { p } = scripted([done]);
    const { gen, store, log, c } = setup(p);
    await gen.start(input());
    c.advance(31_000);
    await gen.start(input());
    expect(store.get()?.id).toBe("av2");
    expect(log).toContain("rmAvatar av1");
    await store.delete();
    expect(store.get()).toBeNull();
    expect(log).toContain("rmAvatar av2");
  });

  it("rejects an invalid result and stores nothing", async () => {
    const bad: ProviderJobState = { jobId: "j1", phase: "done", result: { bust: { ...img("https://x/b"), w: 0 }, full: img("https://x/f"), build: "neutral" } };
    const { p } = scripted([bad]);
    const { gen, store } = setup(p);
    await expect(gen.start(input())).rejects.toMatchObject({ code: "invalid_result" });
    expect(store.get()).toBeNull();
  });
});

describe("store", () => {
  it("survives a restart and ignores garbage", async () => {
    const kv = memoryKeyValue();
    const { files } = fakeFiles();
    const a = new PersonalAvatarStore(kv, files);
    expect(await a.load()).toBeNull();
    await kv.setItem("evolv.personalAvatar.current.v1", "{not json");
    expect(await new PersonalAvatarStore(kv, files).load()).toBeNull();
    const av = { schema: "evolv.personal-avatar", version: 1, id: "x", source: "demo", provider: "demo", createdAt: "t", build: "neutral", bust: img(1), full: img(2) };
    await kv.setItem("evolv.personalAvatar.current.v1", JSON.stringify(av));
    expect((await new PersonalAvatarStore(kv, files).load())?.id).toBe("x");
    expect(parsePersonalAvatar({ ...av, version: 2 })).toBeNull();
  });
});

describe("remote provider (contract mapping)", () => {
  const manifest = { schema: "evolv.personal-avatar", version: 1, bust: { file: "bust.webp", w: 1024, h: 1024, figure: [0.1, 0, 0.8, 1] }, full: { file: "full.webp", w: 768, h: 1536, figure: [0.2, 0.02, 0.6, 0.96], face: [0.4, 0.05, 0.2, 0.1] } };
  const res = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
  it("maps HTTP errors and results", async () => {
    const replies = [res(422, { issues: ["blurry"] }), res(429, {}, { "retry-after": "60" }), res(403, {}), res(200, { jobId: "j9", phase: "done", result: { manifest, bustUrl: "https://c/b", fullUrl: "https://c/f" } })];
    const seen: string[] = [];
    const p = createRemoteProvider({ endpoint: "https://api.example/v1/personal-avatar", name: "t", getToken: async () => "tok", fetch: (async (url: string, init: RequestInit) => { seen.push(`${init.method} ${url} ${(init.headers as Record<string, string>).Authorization}`); return replies.shift()!; }) as never });
    await expect(p.submit(input())).rejects.toMatchObject({ code: "photo_rejected", issues: ["blurry"] });
    await expect(p.submit(input())).rejects.toMatchObject({ code: "rate_limited", retryAfterMs: 60_000 });
    await expect(p.submit(input())).rejects.toMatchObject({ code: "disabled" });
    const st = await p.poll("j9");
    expect(st.phase).toBe("done");
    expect(st.result?.full.uri).toBe("https://c/f");
    expect(st.result?.full.face).toEqual([0.4, 0.05, 0.2, 0.1]);
    expect(seen[3]).toBe("GET https://api.example/v1/personal-avatar/jobs/j9 Bearer tok");
    expect(() => createRemoteProvider({ endpoint: "http://x", name: "t", getToken: async () => null })).toThrow();
  });
  it("imagesFromManifest refuses a wrong schema", () => {
    expect(imagesFromManifest({ schema: "x" }, { bust: "a", full: "b" })).toBeNull();
  });
});

describe("photo check, compat, framing", () => {
  it("applies the pipeline's thresholds", () => {
    expect(evaluateMetrics({ w: 768, h: 1024, faces: 1, faceWidthShare: 0.4, sharpness: 120, faceLuma: 140, yaw: 0.05 }).ok).toBe(true);
    expect(evaluateMetrics({ w: 400, h: 600, faces: 2, faceWidthShare: 0.1, sharpness: 10, faceLuma: 30, yaw: 0.6, faceCut: true }).issues).toEqual(["low_resolution", "multiple_faces", "face_too_small", "blurry", "too_dark", "not_frontal", "face_cut"]);
  });
  it("disables every catalog appearance control with a personal avatar", () => {
    expect(CATALOG_FIELDS.every((f) => !isCatalogFieldEditable(f, true))).toBe(true);
    expect(CATALOG_FIELDS.every((f) => isCatalogFieldEditable(f, false))).toBe(true);
  });
  it("frames each view inside its box", () => {
    const av = parsePersonalAvatar({ schema: "evolv.personal-avatar", version: 1, id: "x", source: "demo", provider: "demo", createdAt: "t", build: "neutral", bust: img(1), full: { uri: 2, w: 768, h: 1536, figure: [0.25, 0.03, 0.5, 0.94], face: [0.43, 0.05, 0.14, 0.07] } })!;
    const full = placePersonal(av, "full", 300, 600);
    const figBottom = full.top + (0.03 + 0.94) * full.height;
    expect(figBottom).toBeLessThanOrEqual(600);
    expect(full.top + 0.03 * full.height).toBeGreaterThanOrEqual(0);
    const figL = full.left + 0.25 * full.width;
    expect(figL).toBeGreaterThanOrEqual(0);
    expect(figL + 0.5 * full.width).toBeLessThanOrEqual(300);
    const face = placePersonal(av, "face", 64, 64);
    const fcx = face.left + (0.35 + 0.15) * face.width;
    expect(Math.abs(fcx - 32)).toBeLessThan(1);
    const bust = placePersonal(av, "bust", 320, 400);
    expect(bust.width).toBe(320);
    expect(bust.faceBottom).toBeGreaterThan(0.3);
    expect(bust.faceBottom).toBeLessThan(0.7);
  });
});
