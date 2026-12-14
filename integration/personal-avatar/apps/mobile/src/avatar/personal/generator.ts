/**
 * Asynchronous generation of the personal avatar: one job at a time, consent → limits → submit → poll → download →
 * store, with retries on transient errors, an overall timeout, cancellation, and the photo deleted at the end WHATEVER
 * the outcome (done, failed, cancelled).
 *
 * The UI subscribes to `snapshot()` (phase, progress, error) and can leave the screen: the job keeps running while the
 * app is alive. (A job lost when the app is killed is simply started again: nothing half-made is stored.)
 */
import { AvatarError, isAvatarError } from "./errors";
import type { AvatarProvider, GenerationInput, JobPhase, ProviderJobState } from "./provider";
import type { AvatarFiles } from "./storage";
import type { PersonalAvatarStore } from "./store";
import type { UsageLimiter } from "./quota";
import { PERSONAL_AVATAR_SCHEMA, PERSONAL_AVATAR_VERSION, type PersonalAvatar, type PersonalImage } from "./types";

export type GeneratorPhase = "idle" | JobPhase;

export type GeneratorSnapshot = {
  phase: GeneratorPhase;
  progress?: number;
  error?: AvatarError;
  avatar?: PersonalAvatar;
};

export type GeneratorDeps = {
  provider: AvatarProvider;
  store: PersonalAvatarStore;
  files: AvatarFiles;
  limiter: UsageLimiter;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  newId?: () => string;
  /** Poll interval (default 2 s). */
  pollMs?: number;
  /** Whole job, submit to stored avatar (default 4 min). */
  timeoutMs?: number;
  /** Retries of a transient error, per call (default 3, backoff 1 s, 2 s, 4 s). */
  maxRetries?: number;
};

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new AvatarError("cancelled"));
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new AvatarError("cancelled"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

const randomId = () => `pa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

export class PersonalAvatarGenerator {
  private snap: GeneratorSnapshot = { phase: "idle" };
  private listeners = new Set<() => void>();
  private abort: AbortController | null = null;
  private jobId: string | null = null;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly newId: () => string;

  constructor(private readonly deps: GeneratorDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? defaultSleep;
    this.newId = deps.newId ?? randomId;
  }

  snapshot(): GeneratorSnapshot {
    return this.snap;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  isRunning(): boolean {
    return this.abort !== null;
  }

  /** Back to idle after a finished/failed/cancelled job (the UI's "Riprova" or leaving the flow). */
  reset(): void {
    if (!this.abort) this.set({ phase: "idle" });
  }

  private set(s: GeneratorSnapshot) {
    this.snap = s;
    for (const fn of this.listeners) fn();
  }

  /** Runs a generation. Resolves with the stored avatar; rejects with an AvatarError (also kept in the snapshot). */
  async start(input: GenerationInput): Promise<PersonalAvatar> {
    if (this.abort) throw new AvatarError("busy");
    const ctrl = new AbortController();
    this.abort = ctrl;
    this.jobId = null;
    const { provider, limiter } = this.deps;
    try {
      if (!input.consent?.given) throw new AvatarError("consent_required");
      this.set({ phase: "queued" });
      const t0 = this.now();
      const deadline = t0 + (this.deps.timeoutMs ?? 240_000);
      if (provider.capabilities.commercial) {
        const q = await limiter.check(t0);
        if (!q.ok) throw new AvatarError("rate_limited", { retryAfterMs: q.retryAfterMs, message: q.reason });
      }
      const { jobId } = await this.retry(() => provider.submit(input, ctrl.signal), ctrl.signal);
      this.jobId = jobId;
      if (provider.capabilities.commercial) await limiter.record(this.now());
      let state: ProviderJobState;
      for (;;) {
        state = await this.retry(() => provider.poll(jobId, ctrl.signal), ctrl.signal);
        if (state.phase === "done" || state.phase === "failed" || state.phase === "cancelled") break;
        this.set({ phase: state.phase, ...(state.progress !== undefined ? { progress: state.progress } : {}) });
        if (this.now() > deadline) {
          await provider.cancel(jobId).catch(() => undefined);
          throw new AvatarError("timeout", { retryable: true });
        }
        await this.sleep(this.deps.pollMs ?? 2000, ctrl.signal);
      }
      if (state.phase === "cancelled") throw new AvatarError("cancelled");
      if (state.phase === "failed" || !state.result) {
        const e = state.error;
        throw new AvatarError(e?.code ?? "provider", { retryable: e?.retryable ?? false, ...(e?.issues ? { issues: e.issues } : {}), ...(e?.retryAfterMs !== undefined ? { retryAfterMs: e.retryAfterMs } : {}) });
      }
      this.set({ phase: "finishing", progress: 0.95 });
      const avatar = await this.persist(state.result, provider.id);
      await provider.purge(jobId).catch(() => undefined); // our copy is on the device: the provider keeps nothing
      this.set({ phase: "done", progress: 1, avatar });
      return avatar;
    } catch (err) {
      const e = ctrl.signal.aborted ? new AvatarError("cancelled") : isAvatarError(err) ? err : new AvatarError("provider", { message: String(err) });
      this.set({ phase: e.code === "cancelled" ? "cancelled" : "failed", error: e });
      throw e;
    } finally {
      this.abort = null;
      // privacy: the prepared photo leaves the device's storage whatever happened
      await this.deps.files.remove(input.photo.uri).catch(() => undefined);
    }
  }

  /** Cancels the running job (no-op when idle). The provider is asked to drop the job and the photo. */
  async cancel(): Promise<void> {
    const ctrl = this.abort;
    if (!ctrl) return;
    ctrl.abort();
    if (this.jobId) await this.deps.provider.cancel(this.jobId).catch(() => undefined);
  }

  private async retry<T>(fn: () => Promise<T>, signal: AbortSignal): Promise<T> {
    const max = this.deps.maxRetries ?? 3;
    for (let i = 0; ; i++) {
      if (signal.aborted) throw new AvatarError("cancelled");
      try {
        return await fn();
      } catch (err) {
        if (signal.aborted) throw new AvatarError("cancelled");
        const transient = isAvatarError(err) ? err.retryable && err.code !== "rate_limited" : true;
        if (!transient || i >= max) throw isAvatarError(err) ? err : new AvatarError("network", { message: String(err) });
        await this.sleep(1000 * 2 ** i, signal);
      }
    }
  }

  private async persist(result: { bust: PersonalImage; full: PersonalImage; build: "neutral" | "declared" }, providerId: string): Promise<PersonalAvatar> {
    const id = this.newId();
    const local = async (img: PersonalImage, name: string): Promise<PersonalImage> =>
      typeof img.uri === "number" ? img : { ...img, uri: await this.deps.files.save(img.uri, name, id) };
    const ok = (img: PersonalImage) => img.w > 0 && img.h > 0 && img.figure.length === 4;
    if (!ok(result.bust) || !ok(result.full)) throw new AvatarError("invalid_result");
    let bust: PersonalImage, full: PersonalImage;
    try {
      bust = await local(result.bust, "bust.webp");
      full = await local(result.full, "full.webp");
    } catch (err) {
      await this.deps.files.removeAvatar(id).catch(() => undefined);
      throw new AvatarError("network", { retryable: true, message: String(err) });
    }
    const avatar: PersonalAvatar = {
      schema: PERSONAL_AVATAR_SCHEMA,
      version: PERSONAL_AVATAR_VERSION,
      id,
      source: typeof result.bust.uri === "number" ? "demo" : "generated",
      provider: providerId,
      createdAt: new Date(this.now()).toISOString(),
      build: result.build,
      bust,
      full,
    };
    await this.deps.store.set(avatar);
    return avatar;
  }
}
