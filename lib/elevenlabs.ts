import "server-only";
import type { LanguageCode } from "@/types/patient";
import type { Alignment } from "@/types/video-job";
import { getConfig } from "./config";
import { elevenLabsFetch, ElevenLabsError } from "./elevenlabs-http";
import { AppError } from "./errors";
import { LANGUAGES } from "./languages";
import { withRetry } from "./retry";

export interface Narration {
  audio: Buffer;
  mimeType: "audio/mpeg";
  alignment: Alignment | null;
}

export function buildSpeechRequest(text: string, language: LanguageCode) {
  const modelId = getConfig().elevenLabs.modelFor(language) ?? LANGUAGES[language].defaultTtsModel;
  const isMultilingualV2 = modelId === "eleven_multilingual_v2";
  return {
    text,
    model_id: modelId,
    // language_code is documented as unsupported for multilingual_v2.
    ...(isMultilingualV2
      ? // Default speed: slowing speech down risks the video model's length limit.
        { voice_settings: { stability: 0.6, similarity_boost: 0.75 } }
      : { language_code: language }),
  };
}

/** Text-to-speech with character timings (used to synchronise captions). */
export async function synthesiseNarration(text: string, language: LanguageCode): Promise<Narration> {
  const { elevenLabs } = getConfig();
  const voiceId = elevenLabs.voiceIdFor(language);
  if (!elevenLabs.apiKey || !voiceId) {
    throw new AppError("ElevenLabs API key and voice ID are required.", 500);
  }
  const result = (await withRetry(
    () =>
      elevenLabsFetch(
        `/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`,
        { apiKey: elevenLabs.apiKey!, method: "POST", body: buildSpeechRequest(text, language), timeoutMs: 120_000 },
      ),
    {
      attempts: 3,
      baseDelayMs: 2000,
      // A timeout is not retried: the first request may already have been charged.
      shouldRetry: (e) => e instanceof ElevenLabsError && (e.httpStatus === 429 || e.httpStatus >= 500),
    },
  )) as { audio_base64?: string; alignment?: Alignment | null };

  if (!result.audio_base64) throw new AppError("ElevenLabs returned no audio.", 502);
  return {
    audio: Buffer.from(result.audio_base64, "base64"),
    mimeType: "audio/mpeg",
    alignment: result.alignment ?? null,
  };
}
