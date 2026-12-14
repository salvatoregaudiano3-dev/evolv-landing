/**
 * Demo provider: no AI, no network, no cost. It replays the six approved demo avatars (synthetic people generated for
 * the prototype) with the real phases and timings compressed, so the whole flow (upload → check → creating → meet →
 * confirm/regenerate) works in a build without any backend. The chosen photo is ignored and deleted like a real one.
 */
import type { AvatarProvider, JobPhase, ProviderJobState } from "../provider";
import type { PersonalImage } from "../types";

export type DemoAvatar = { id: string; label: string; photo: number; bust: PersonalImage; full: PersonalImage };

/** Phases and their share of the demo's duration. */
const STEPS: [JobPhase, number][] = [["checking", 0.1], ["generating_bust", 0.45], ["generating_full", 0.4], ["finishing", 0.05]];

export function createDemoProvider(avatars: readonly DemoAvatar[], opts: { durationMs?: number; now?: () => number } = {}): AvatarProvider {
  const duration = opts.durationMs ?? 6000;
  const now = opts.now ?? Date.now;
  const jobs = new Map<string, { start: number; pick: DemoAvatar; cancelled: boolean }>();
  let n = 0;
  return {
    id: "demo",
    capabilities: { commercial: false, deletesPhoto: true, typicalMs: duration },
    async submit(input) {
      if (!avatars.length) throw new Error("no demo avatars bundled");
      const pick = avatars.find((a) => a.id === input.demoId) ?? avatars[n % avatars.length]!;
      const jobId = `demo_${++n}`;
      jobs.set(jobId, { start: now(), pick, cancelled: false });
      return { jobId };
    },
    async poll(jobId): Promise<ProviderJobState> {
      const j = jobs.get(jobId);
      if (!j) return { jobId, phase: "failed", error: { code: "provider", retryable: false } };
      if (j.cancelled) return { jobId, phase: "cancelled" };
      const t = (now() - j.start) / duration;
      if (t >= 1) return { jobId, phase: "done", progress: 1, result: { bust: j.pick.bust, full: j.pick.full, build: "neutral" } };
      let acc = 0;
      for (const [phase, share] of STEPS) {
        if (t < acc + share) return { jobId, phase, progress: Math.max(0, Math.min(0.99, t)) };
        acc += share;
      }
      return { jobId, phase: "finishing", progress: 0.99 };
    },
    async cancel(jobId) {
      const j = jobs.get(jobId);
      if (j) j.cancelled = true;
    },
    async purge(jobId) {
      jobs.delete(jobId);
    },
  };
}
