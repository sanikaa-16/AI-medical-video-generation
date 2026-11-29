import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";

/** Isolated local storage and no external credentials. */
export function isolatedEnv(extra: Record<string, string> = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "clearly-test-"));
  const blank = [
    "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "OPENAI_BASE_URL", "LLM_MODEL", "ELEVENLABS_API_KEY",
    "ELEVENLABS_VOICE_ID", "VIDEO_PROVIDER_API_KEY", "VIDEO_PROVIDER", "VIDEO_PROVIDER_MODEL_ID",
    "VIDEO_PROVIDER_RESOLUTION", "VIDEO_MAX_AUDIO_SECONDS", "ELEVENLABS_BASE_URL", "ELEVENLABS_TTS_MODEL_EN",
    "ELEVENLABS_TTS_MODEL_HI", "ELEVENLABS_TTS_MODEL_KN", "ALLOW_UNREVIEWED_SAMPLE_CONTENT", "SCRIPT_PROVIDER",
    "BACKGROUND_MUSIC_PATH", "DOCTOR_REFERENCE_IMAGE_PATH", "DOCTOR_FACE_CROP",
  ];
  for (const name of blank) vi.stubEnv(name, "");
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("DEMO_STAGE_DELAY_MS", "0");
  vi.stubEnv("DATA_DIR", dir);
  for (const [name, value] of Object.entries(extra)) vi.stubEnv(name, value);
  return dir;
}
