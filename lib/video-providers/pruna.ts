import "server-only";
import { getConfig } from "../config";
import { AppError } from "../errors";
import { ProviderHttpError } from "../provider-error";
import { withRetry } from "../retry";
import { VIDEO_PROVIDERS } from "../video-models";
import {
  SubmissionRejectedError,
  type MediaInput,
  type VideoCapabilities,
  type VideoGenerationRequest,
  type VideoGenerationResult,
  type VideoProvider,
} from "../video-provider";

export const PRUNA_BASE_URL = "https://api.pruna.ai";

const HINTS: Record<number, string> = {
  401: "Check VIDEO_PROVIDER_API_KEY.",
  402: "Check billing and credits in the Pruna dashboard.",
  403: "Check the key, billing and accepted terms in the Pruna dashboard.",
  422: "The request was blocked by moderation, or an input was invalid.",
  429: "Rate limit reached. Wait a minute and retry.",
};

export async function prunaFetch(
  pathname: string,
  apiKey: string,
  init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string | FormData; timeoutMs: number },
): Promise<unknown> {
  const response = await fetch(`${PRUNA_BASE_URL}${pathname}`, {
    method: init.method ?? "GET",
    headers: { apikey: apiKey, ...init.headers },
    body: init.body,
    signal: AbortSignal.timeout(init.timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    const hint = HINTS[response.status] ? ` ${HINTS[response.status]}` : "";
    throw new ProviderHttpError(
      response.status,
      "pruna_error",
      `Pruna error ${response.status}: ${detail || response.statusText}.${hint}`,
    );
  }
  return response.json();
}

/** Uploads an input file (not billed; Pruna deletes uploads shortly afterwards). */
export async function uploadToPruna(apiKey: string, input: MediaInput, filename: string): Promise<string> {
  const form = new FormData();
  form.append("content", new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }), filename);
  const result = (await withRetry(
    () => prunaFetch("/v1/files", apiKey, { method: "POST", body: form, timeoutMs: 120_000 }),
    {
      attempts: 3,
      baseDelayMs: 2000,
      shouldRetry: (e) => e instanceof ProviderHttpError && (e.httpStatus === 429 || e.httpStatus >= 500),
    },
  )) as { urls?: { get?: string } };
  if (!result.urls?.get) throw new AppError("Pruna did not return a file address.", 502);
  return result.urls.get;
}

export class PrunaVideoProvider implements VideoProvider {
  readonly id = "pruna";
  readonly outputIsAssembled = false;

  private get settings() {
    return getConfig().video;
  }

  get displayName() {
    return `Pruna (${this.settings.modelId})`;
  }

  get capabilities(): VideoCapabilities {
    const model = VIDEO_PROVIDERS.pruna.models[this.settings.modelId];
    const limits = [model?.maxAudioSeconds, this.settings.maxAudioSeconds].filter(
      (v): v is number => typeof v === "number",
    );
    return {
      imageReference: Boolean(model),
      audioDrivenLipSync: Boolean(model),
      acceptsPrompt: true,
      acceptsAspectRatio: false, // Follows the input image.
      acceptsDuration: false, // Follows the narration audio.
      maxAudioSeconds: limits.length ? Math.min(...limits) : null,
      minPollIntervalMs: 5_000,
    };
  }

  buildPredictionBody(imageUrl: string, audioUrl: string, prompt: string) {
    return {
      input: {
        image: imageUrl,
        audio: audioUrl,
        resolution: this.settings.resolution,
        video_prompt: prompt,
        // The API's default turns the safety check off; patients' videos keep it on.
        disable_safety_filter: false,
        // Send our prompt as written (no third-party rewriting of it).
        disable_prompt_upsampling: true,
      },
    };
  }

  async submit(request: VideoGenerationRequest): Promise<VideoGenerationResult> {
    const { apiKey, modelId } = this.settings;
    let urls: [string, string];
    try {
      urls = [
        await uploadToPruna(apiKey!, request.doctorImage, `doctor.${request.doctorImage.mimeType.split("/")[1]}`),
        await uploadToPruna(apiKey!, request.narrationAudio, "narration.mp3"),
      ];
    } catch (error) {
      // No prediction exists yet, so nothing was billed.
      throw new SubmissionRejectedError(error instanceof Error ? error.message : "Uploading to Pruna failed.");
    }

    try {
      const response = (await withRetry(
        () =>
          prunaFetch("/v1/predictions", apiKey!, {
            method: "POST",
            headers: { "Content-Type": "application/json", Model: modelId },
            body: JSON.stringify(this.buildPredictionBody(urls[0], urls[1], request.prompt)),
            timeoutMs: 120_000,
          }),
        {
          attempts: 3,
          baseDelayMs: 5000,
          // Only 429 is retried. After a timeout or 5xx a billable job may exist.
          shouldRetry: (e) => e instanceof ProviderHttpError && e.httpStatus === 429,
        },
      )) as { id?: string };
      if (!response.id) throw new AppError("Pruna did not return a prediction id.", 502);
      return { providerJobId: response.id, status: "pending" };
    } catch (error) {
      if (error instanceof ProviderHttpError && error.httpStatus < 500) {
        throw new SubmissionRejectedError(error.message);
      }
      throw error;
    }
  }

  async getStatus(providerJobId: string): Promise<VideoGenerationResult> {
    const body = (await prunaFetch(
      `/v1/predictions/status/${encodeURIComponent(providerJobId)}`,
      this.settings.apiKey!,
      { timeoutMs: 30_000 },
    )) as { status: string; generation_url?: string; message?: string; error?: string };
    if (body.status === "succeeded") {
      return { providerJobId, status: "completed", videoUrl: body.generation_url };
    }
    if (body.status === "failed" || body.status === "canceled") {
      return { providerJobId, status: "failed", errorMessage: body.error || body.message || body.status };
    }
    return { providerJobId, status: body.status === "starting" ? "pending" : "generating" };
  }

  async download(result: VideoGenerationResult): Promise<Buffer> {
    if (!result.videoUrl) throw new AppError("Pruna did not return a video address.", 502);
    const url = new URL(result.videoUrl, PRUNA_BASE_URL);
    if (url.protocol !== "https:") throw new AppError("Pruna returned an insecure video address.", 502);
    return withRetry(
      async () => {
        const timeout = AbortSignal.timeout(180_000);
        // The key goes only to Pruna's own host, and is not carried across redirects.
        const ownHost = url.origin === PRUNA_BASE_URL;
        let response = await fetch(url.href, {
          headers: ownHost ? { apikey: this.settings.apiKey! } : {},
          redirect: "manual",
          signal: timeout,
          cache: "no-store",
        });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          response = await fetch(new URL(location, url).href, { signal: timeout, cache: "no-store" });
        }
        if (!response.ok) throw new AppError(`Downloading the video failed (${response.status}).`, 502);
        return Buffer.from(await response.arrayBuffer());
      },
      { attempts: 3, baseDelayMs: 2000, shouldRetry: () => true },
    );
  }
}
