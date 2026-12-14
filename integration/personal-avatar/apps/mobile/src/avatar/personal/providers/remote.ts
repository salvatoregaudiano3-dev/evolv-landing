/**
 * Remote provider: any backend implementing PROVIDER_CONTRACT.md (EVOLV's own server; the model or vendor behind it
 * is the backend's business). NOT USED until commercial generation is authorized: `resolvePersonalAvatarConfig`
 * returns "disabled" without EXPO_PUBLIC_PERSONAL_AVATAR_AI_AUTHORIZED=1, and the backend refuses on its side too.
 *
 * Upload: multipart (field "photo", JPEG prepared on the device: no EXIF) + "consent" JSON + optional "build".
 * Auth: the app's session token (Supabase JWT) in Authorization: Bearer; the backend checks it and its own quota.
 */
import { AvatarError, type PhotoIssue } from "../errors";
import type { AvatarProvider, GenerationInput, ProviderJobState } from "../provider";
import { imagesFromManifest } from "../types";

export type RemoteProviderOptions = {
  endpoint: string; // https://…/v1/personal-avatar
  name: string;
  getToken: () => Promise<string | null>;
  fetch?: typeof fetch;
  typicalMs?: number;
};

type JobJson = {
  jobId: string;
  phase: ProviderJobState["phase"];
  progress?: number;
  error?: { code: string; retryable?: boolean; issues?: string[]; retryAfterMs?: number };
  result?: { manifest: unknown; bustUrl: string; fullUrl: string; build?: "neutral" | "declared" };
};

export function createRemoteProvider(o: RemoteProviderOptions): AvatarProvider {
  if (!/^https:\/\//.test(o.endpoint)) throw new Error("remote provider needs an https endpoint");
  const f = o.fetch ?? fetch;
  const base = o.endpoint.replace(/\/+$/, "");

  async function call(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    const token = await o.getToken();
    let res: Response;
    try {
      res = await f(`${base}${path}`, { ...init, signal, headers: { ...(init.headers as object), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    } catch (err) {
      if (signal?.aborted) throw new AvatarError("cancelled");
      throw new AvatarError("network", { message: String(err) });
    }
    if (res.status === 403) throw new AvatarError("disabled");
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      throw new AvatarError("rate_limited", { retryable: false, ...(Number.isFinite(ra) && ra > 0 ? { retryAfterMs: ra * 1000 } : {}) });
    }
    if (res.status === 422) {
      const body = (await res.json().catch(() => ({}))) as { issues?: PhotoIssue[] };
      throw new AvatarError("photo_rejected", { issues: body.issues ?? [] });
    }
    if (res.status === 408 || res.status >= 500) throw new AvatarError("provider", { retryable: true, message: `HTTP ${res.status}` });
    if (!res.ok) throw new AvatarError("provider", { retryable: false, message: `HTTP ${res.status}` });
    return res;
  }

  const toState = (j: JobJson): ProviderJobState => {
    if (j.phase === "done") {
      const imgs = j.result ? imagesFromManifest(j.result.manifest, { bust: j.result.bustUrl, full: j.result.fullUrl }) : null;
      if (!imgs) return { jobId: j.jobId, phase: "failed", error: { code: "invalid_result", retryable: false } };
      return { jobId: j.jobId, phase: "done", progress: 1, result: { ...imgs, build: j.result?.build ?? "neutral" } };
    }
    if (j.phase === "failed") {
      const code = j.error?.code;
      const known = code === "photo_rejected" || code === "rate_limited" || code === "invalid_result" ? code : "provider";
      return {
        jobId: j.jobId,
        phase: "failed",
        error: { code: known, retryable: !!j.error?.retryable, ...(j.error?.issues ? { issues: j.error.issues as PhotoIssue[] } : {}), ...(j.error?.retryAfterMs !== undefined ? { retryAfterMs: j.error.retryAfterMs } : {}) },
      };
    }
    return { jobId: j.jobId, phase: j.phase, ...(j.progress !== undefined ? { progress: j.progress } : {}) };
  };

  return {
    id: `remote:${o.name}`,
    capabilities: { commercial: true, deletesPhoto: true, typicalMs: o.typicalMs ?? 30_000 },
    async submit(input: GenerationInput, signal) {
      const form = new FormData();
      // React Native's FormData takes { uri, name, type } for a file
      form.append("photo", { uri: input.photo.uri, name: "photo.jpg", type: "image/jpeg" } as unknown as Blob);
      form.append("consent", JSON.stringify(input.consent));
      if (input.build) form.append("build", input.build);
      const res = await call("/jobs", { method: "POST", body: form }, signal);
      const j = (await res.json()) as { jobId?: string };
      if (!j.jobId) throw new AvatarError("provider", { message: "no jobId" });
      return { jobId: j.jobId };
    },
    async poll(jobId, signal) {
      const res = await call(`/jobs/${encodeURIComponent(jobId)}`, { method: "GET" }, signal);
      return toState((await res.json()) as JobJson);
    },
    async cancel(jobId) {
      await call(`/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
    },
    async purge(jobId) {
      await call(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
    },
  };
}
