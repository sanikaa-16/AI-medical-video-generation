import "server-only";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import { demoAssetPath } from "../demo-assets";
import type { VideoCapabilities, VideoGenerationResult, VideoProvider } from "../video-provider";

/**
 * Generates nothing. Returns a pre-built, watermarked sample after a short delay
 * so the whole workflow can be shown without spending credits.
 */
export class DemoVideoProvider implements VideoProvider {
  readonly id = "demo";
  readonly displayName = "Demo sample (no AI generation)";
  readonly outputIsAssembled = true;
  readonly capabilities: VideoCapabilities = {
    imageReference: false,
    audioDrivenLipSync: false,
    acceptsPrompt: false,
    acceptsAspectRatio: false,
    acceptsDuration: false,
    maxAudioSeconds: null,
    minPollIntervalMs: 0,
  };

  constructor(
    private readonly procedure: string,
    private readonly language: LanguageCode,
    private readonly length: ScriptLength,
  ) {}

  async submit(): Promise<VideoGenerationResult> {
    return { providerJobId: `demo-${randomUUID()}`, status: "pending" };
  }

  async getStatus(providerJobId: string): Promise<VideoGenerationResult> {
    return { providerJobId, status: "completed" };
  }

  download(): Promise<Buffer> {
    return readFile(/* turbopackIgnore: true */ demoAssetPath(this.procedure, this.language, this.length, "mp4"));
  }
}
