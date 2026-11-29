import "server-only";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import { getConfig } from "./config";
import { AppError } from "./errors";
import { DemoVideoProvider } from "./video-providers/demo";
import { ElevenLabsVideoProvider } from "./video-providers/elevenlabs";
import { PrunaVideoProvider } from "./video-providers/pruna";

export interface MediaInput {
  bytes: Buffer;
  mimeType: string;
}

export interface VideoGenerationRequest {
  doctorImage: MediaInput;
  narrationAudio: MediaInput & { durationSeconds: number };
  prompt: string;
  aspectRatio: "9:16";
  durationSeconds: number;
  language: LanguageCode;
}

export type ProviderStatus = "pending" | "generating" | "completed" | "failed";

export interface VideoGenerationResult {
  providerJobId: string;
  status: ProviderStatus;
  /** Present when completed. May be short-lived: download immediately. */
  videoUrl?: string;
  errorMessage?: string;
}

export interface VideoCapabilities {
  imageReference: boolean;
  audioDrivenLipSync: boolean;
  /** Inputs the model does not accept are NOT sent; the UI and docs say so. */
  acceptsPrompt: boolean;
  acceptsAspectRatio: boolean;
  acceptsDuration: boolean;
  maxAudioSeconds: number | null;
  minPollIntervalMs: number;
}

export interface VideoProvider {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: VideoCapabilities;
  /** True when the output already contains captions and visuals. */
  readonly outputIsAssembled: boolean;
  submit(request: VideoGenerationRequest): Promise<VideoGenerationResult>;
  getStatus(providerJobId: string): Promise<VideoGenerationResult>;
  download(result: VideoGenerationResult): Promise<Buffer>;
}

/** The provider definitely did not create a job, so submitting again is safe. */
export class SubmissionRejectedError extends AppError {
  constructor(message: string) {
    super(message, 502);
    this.name = "SubmissionRejectedError";
  }
}

const ADAPTERS: Record<string, () => VideoProvider> = {
  pruna: () => new PrunaVideoProvider(),
  elevenlabs: () => new ElevenLabsVideoProvider(),
};

/**
 * To add a provider: implement VideoProvider in lib/video-providers/, register it
 * here and in lib/video-models.ts. The pipeline needs no changes.
 */
export function getVideoProvider(options: {
  demo: boolean;
  procedureSlug: string;
  language: LanguageCode;
  length: ScriptLength;
}): VideoProvider {
  if (options.demo) return new DemoVideoProvider(options.procedureSlug, options.language, options.length);
  const { video } = getConfig();
  const adapter = ADAPTERS[video.provider];
  if (!adapter) throw new AppError(`No adapter is implemented for video provider "${video.provider}".`, 500);
  const provider = adapter();
  // Never quietly substitute a workflow without audio-driven lip sync.
  if (!provider.capabilities.audioDrivenLipSync || !provider.capabilities.imageReference) {
    throw new AppError(`Model "${video.modelId}" cannot animate a reference image from narration audio.`, 500);
  }
  return provider;
}
