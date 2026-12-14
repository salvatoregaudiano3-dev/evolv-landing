/**
 * The replaceable AI provider. The app talks only to this interface: the demo provider, a disabled provider, and a
 * remote provider (any backend that implements `PROVIDER_CONTRACT.md`: our own GPU server running
 * scripts/avatar/personal, or an external API behind our server). Swapping the model or the vendor changes the backend,
 * not the app.
 */
import type { PhotoIssue } from "./errors";
import type { PersonalImage } from "./types";

export type ConsentRecord = {
  given: true;
  /** ISO time the user ticked the consent. */
  at: string;
  /** Version of the consent text shown (CONSENT_TEXT_VERSION). */
  textVersion: string;
};

/** A build the user stated (optional). Never inferred from the photo. */
export type DeclaredBuild = "slim" | "medium" | "athletic" | "full";

export type GenerationInput = {
  /** A photo already prepared on the device (resized, re-encoded JPEG: no EXIF/GPS). */
  photo: { uri: string; w: number; h: number; bytes?: number };
  consent: ConsentRecord;
  build?: DeclaredBuild;
  /** Demo provider only: which of the six demo avatars to return. */
  demoId?: string;
};

export type JobPhase = "queued" | "checking" | "generating_bust" | "generating_full" | "finishing" | "done" | "failed" | "cancelled";

export type ProviderResult = {
  /** Where the client downloads the images (remote) or the bundled modules (demo). */
  bust: PersonalImage;
  full: PersonalImage;
  build: "neutral" | "declared";
};

export type ProviderJobState = {
  jobId: string;
  phase: JobPhase;
  /** 0..1, when the provider knows it. */
  progress?: number;
  result?: ProviderResult;
  error?: { code: "photo_rejected" | "provider" | "rate_limited" | "invalid_result"; retryable: boolean; issues?: PhotoIssue[]; retryAfterMs?: number };
};

export type ProviderCapabilities = {
  /** True when a real AI model runs (costs money per generation). */
  commercial: boolean;
  /** The provider deletes the photo after generation and never uses it for training (contract requirement). */
  deletesPhoto: boolean;
  /** Typical end-to-end time, for the "Creating your avatar" screen. */
  typicalMs: number;
};

export interface AvatarProvider {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;
  /** Starts a job. Throws AvatarError("disabled") when the provider cannot generate. */
  submit(input: GenerationInput, signal?: AbortSignal): Promise<{ jobId: string }>;
  poll(jobId: string, signal?: AbortSignal): Promise<ProviderJobState>;
  /** Best effort: stops the job and deletes what the provider holds for it (photo included). */
  cancel(jobId: string): Promise<void>;
  /** Deletes every copy the provider still holds of this job's outputs (after download, and on "Elimina avatar"). */
  purge(jobId: string): Promise<void>;
}

export const CONSENT_TEXT_VERSION = "2026-12-v1";
export const CONSENT_TEXT =
  "Acconsento al trattamento della mia fotografia per creare il mio avatar. La foto non verrà usata per addestrare modelli e sarà eliminata subito dopo la generazione.";
