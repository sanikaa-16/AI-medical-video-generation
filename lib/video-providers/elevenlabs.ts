import "server-only";
import { getConfig } from "../config";
import { elevenLabsFetch, ElevenLabsError } from "../elevenlabs-http";
import { AppError } from "../errors";
import { DOCTOR_IMAGE_TYPES, VIDEO_PROVIDERS } from "../video-models";
import { withRetry } from "../retry";
import {
  SubmissionRejectedError,
  type VideoCapabilities,
  type VideoGenerationRequest,
  type VideoGenerationResult,
  type VideoProvider,
} from "../video-provider";

const LIPSYNC_MODELS = VIDEO_PROVIDERS.elevenlabs.models;
const MAX_REFERENCE_BYTES = 25 * 1024 * 1024;

export class ElevenLabsVideoProvider implements VideoProvider {
  readonly id = "elevenlabs";
  readonly outputIsAssembled = false;

  private get settings() {
    return getConfig().video;
  }

  get displayName() {
    return `ElevenLabs (${this.settings.modelId})`;
  }

  get capabilities(): VideoCapabilities {
    const model = LIPSYNC_MODELS[this.settings.modelId];
    const limits = [model?.maxAudioSeconds, this.settings.maxAudioSeconds].filter(
      (v): v is number => typeof v === "number",
    );
    return {
      imageReference: Boolean(model),
      audioDrivenLipSync: Boolean(model),
      acceptsPrompt: false,
      acceptsAspectRatio: false,
      acceptsDuration: false, // Output length follows the narration audio.
      maxAudioSeconds: limits.length ? Math.min(...limits) : null,
      minPollIntervalMs: 10_000, // Documented minimum for video polling.
    };
  }

  /** Only the fields in the API schema; unknown fields are rejected by the API. */
  buildSubmitBody(request: VideoGenerationRequest) {
    const { modelId, resolution } = this.settings;
    const model = LIPSYNC_MODELS[modelId];
    if (!model) throw new SubmissionRejectedError(`Unsupported lip-sync model "${modelId}".`);
    if (!model.resolutions.includes(resolution)) {
      throw new SubmissionRejectedError(`Model ${modelId} does not support ${resolution} output.`);
    }
    if (!Object.values(DOCTOR_IMAGE_TYPES).includes(request.doctorImage.mimeType)) {
      throw new SubmissionRejectedError("The doctor reference image must be a JPEG, PNG or WebP file.");
    }
    for (const input of [request.doctorImage, request.narrationAudio]) {
      if (input.bytes.length > MAX_REFERENCE_BYTES) {
        throw new SubmissionRejectedError("A reference file is larger than the 25 MB inline limit.");
      }
    }
    const reference = (input: { bytes: Buffer; mimeType: string }) => ({
      type: "inline_base64" as const,
      content_base64: input.bytes.toString("base64"),
      mime_type: input.mimeType,
    });
    return {
      model_id: modelId,
      image: reference(request.doctorImage),
      audio: reference(request.narrationAudio),
      resolution,
    };
  }

  async submit(request: VideoGenerationRequest): Promise<VideoGenerationResult> {
    const body = this.buildSubmitBody(request);
    try {
      const response = (await withRetry(
        () =>
          elevenLabsFetch("/v1/flows/video", {
            apiKey: this.settings.apiKey!,
            method: "POST",
            body,
            timeoutMs: 120_000,
          }),
        {
          attempts: 3,
          baseDelayMs: 5000,
          // Only 429 is retried. After a timeout or 5xx a billable job may exist.
          shouldRetry: (e) => e instanceof ElevenLabsError && e.httpStatus === 429,
        },
      )) as { id?: string };
      if (!response.id) throw new AppError("ElevenLabs did not return a generation id.", 502);
      return { providerJobId: response.id, status: "pending" };
    } catch (error) {
      if (error instanceof ElevenLabsError && error.httpStatus < 500) {
        throw new SubmissionRejectedError(error.message);
      }
      throw error;
    }
  }

  async getStatus(providerJobId: string): Promise<VideoGenerationResult> {
    const body = (await elevenLabsFetch(`/v1/flows/video/${encodeURIComponent(providerJobId)}`, {
      apiKey: this.settings.apiKey!,
      timeoutMs: 30_000,
    })) as {
      status: "pending" | "generating" | "completed" | "failed";
      content_url?: string;
      error_message?: string;
      failure_reason?: string;
    };
    if (body.status === "completed") {
      return { providerJobId, status: "completed", videoUrl: body.content_url };
    }
    if (body.status === "failed") {
      return {
        providerJobId,
        status: "failed",
        errorMessage: `${body.failure_reason ?? "unknown"}: ${body.error_message ?? "no details"}`,
      };
    }
    return { providerJobId, status: body.status };
  }

  async download(result: VideoGenerationResult): Promise<Buffer> {
    if (!result.videoUrl || new URL(result.videoUrl).protocol !== "https:") {
      throw new AppError("The provider did not return a secure video URL.", 502);
    }
    // A signed URL: no API key is sent to it.
    return withRetry(
      async () => {
        const response = await fetch(result.videoUrl!, { signal: AbortSignal.timeout(180_000), cache: "no-store" });
        if (!response.ok) throw new AppError(`Downloading the video failed (${response.status}).`, 502);
        return Buffer.from(await response.arrayBuffer());
      },
      { attempts: 3, baseDelayMs: 2000, shouldRetry: () => true },
    );
  }
}
