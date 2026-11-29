import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { DOCTOR_IMAGE_TYPES, VIDEO_PROVIDERS } from "./video-models";

/** Environment access lives here so secrets are read in exactly one place. */
const env = (name: string): string | undefined => {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
};

const intEnv = (name: string, fallback: number): number => {
  const value = Number(env(name));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};

const resolutionEnv = () => {
  const value = env("VIDEO_PROVIDER_RESOLUTION");
  return value === "480p" || value === "1080p" ? value : "720p";
};

/** "x,y,size" in 1080x1920 pixels; ignored unless it fits inside the frame. */
const faceCropEnv = () => {
  const [x, y, size] = (env("DOCTOR_FACE_CROP") ?? "").split(",").map(Number);
  const fits = [x, y, size].every(Number.isInteger) && x >= 0 && y >= 0 && size > 0 && x + size <= 1080 && y + size <= 1920;
  return fits ? { x, y, size } : undefined;
};

/** Prefers the green-screen version of the portrait ("npm run doctor:prepare"). */
const doctorImage = () => {
  const configured = path.resolve(
    /* turbopackIgnore: true */ process.cwd(),
    env("DOCTOR_REFERENCE_IMAGE_PATH") ?? "assets/doctor/reference.png",
  );
  const green = configured.replace(/(-green)?\.[A-Za-z]+$/, "-green.png");
  return existsSync(/* turbopackIgnore: true */ green) ? green : configured;
};

export function getConfig() {
  // Demo mode is the default: real (billable) generation must be opted into.
  const demoMode = (env("DEMO_MODE") ?? "true").toLowerCase() !== "false";
  const videoProvider = env("VIDEO_PROVIDER") ?? "pruna";
  const elevenLabsApiKey = env("ELEVENLABS_API_KEY");
  return {
    demoMode,
    appBaseUrl: env("APP_BASE_URL")?.replace(/\/$/, ""),
    dataDir: path.resolve(/* turbopackIgnore: true */ process.cwd(), env("DATA_DIR") ?? ".data"),
    demoStageDelayMs: intEnv("DEMO_STAGE_DELAY_MS", 2500),
    shareLinkTtlDays: intEnv("SHARE_LINK_TTL_DAYS", 7) || 7,
    clinicAccessPassword: env("CLINIC_ACCESS_PASSWORD"),
    allowUnreviewedContent: env("ALLOW_UNREVIEWED_SAMPLE_CONTENT") === "true",
    supabase: {
      url: env("NEXT_PUBLIC_SUPABASE_URL"),
      serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY"),
      bucket: env("SUPABASE_STORAGE_BUCKET") ?? "patient-media",
    },
    llm: {
      apiKey: env("OPENAI_API_KEY"),
      model: env("LLM_MODEL") ?? "gpt-6.2-sol",
      provider: env("SCRIPT_PROVIDER") === "template" ? ("template" as const) : ("auto" as const),
    },
    elevenLabs: {
      apiKey: elevenLabsApiKey,
      baseUrl: env("ELEVENLABS_BASE_URL")?.replace(/\/$/, "") ?? "https://api.elevenlabs.io",
      voiceId: env("ELEVENLABS_VOICE_ID"),
      voiceIdFor: (lang: string) => env(`ELEVENLABS_VOICE_ID_${lang.toUpperCase()}`) ?? env("ELEVENLABS_VOICE_ID"),
      modelFor: (lang: string) => env(`ELEVENLABS_TTS_MODEL_${lang.toUpperCase()}`),
    },
    video: {
      provider: videoProvider,
      // An ElevenLabs key doubles as the video key; other providers need their own.
      apiKey: env("VIDEO_PROVIDER_API_KEY") ?? (videoProvider === "elevenlabs" ? elevenLabsApiKey : undefined),
      modelId: env("VIDEO_PROVIDER_MODEL_ID") ?? VIDEO_PROVIDERS[videoProvider]?.defaultModel ?? "",
      resolution: resolutionEnv(),
      timeoutMinutes: intEnv("VIDEO_TIMEOUT_MINUTES", 30) || 30,
      /** Optional extra cap on top of the model's own limit. */
      maxAudioSeconds: intEnv("VIDEO_MAX_AUDIO_SECONDS", 0) || undefined,
      doctorImagePath: doctorImage(),
    },
    assembly: {
      ffmpegPath: env("FFMPEG_PATH"),
      musicPath: env("BACKGROUND_MUSIC_PATH"),
      faceCrop: faceCropEnv(),
    },
  };
}

export type AppConfig = ReturnType<typeof getConfig>;

export const isSupabaseConfigured = (config: AppConfig = getConfig()) =>
  Boolean(config.supabase.url && config.supabase.serviceRoleKey);

/** Missing settings that block real (non-demo) generation. */
export function realGenerationProblems(config: AppConfig = getConfig()): string[] {
  const problems: string[] = [];
  if (!config.elevenLabs.apiKey) problems.push("ELEVENLABS_API_KEY is not set.");
  if (!config.elevenLabs.voiceId) problems.push("ELEVENLABS_VOICE_ID is not set.");
  const provider = VIDEO_PROVIDERS[config.video.provider];
  if (!provider) {
    problems.push(`VIDEO_PROVIDER must be one of: ${Object.keys(VIDEO_PROVIDERS).join(", ")}.`);
  }
  if (!config.video.apiKey) problems.push("VIDEO_PROVIDER_API_KEY is not set.");
  // Checked before narration is bought, not only when the video is submitted.
  const model = provider?.models[config.video.modelId];
  if (provider && !model) {
    problems.push(`VIDEO_PROVIDER_MODEL_ID must be one of: ${Object.keys(provider.models).join(", ")}.`);
  } else if (model && !model.resolutions.includes(config.video.resolution)) {
    problems.push(`${config.video.modelId} does not support ${config.video.resolution} output.`);
  }
  const image = config.video.doctorImagePath;
  if (!existsSync(/* turbopackIgnore: true */ image)) {
    problems.push("Doctor reference image not found (see DOCTOR_REFERENCE_IMAGE_PATH).");
  } else if (!DOCTOR_IMAGE_TYPES[path.extname(image).toLowerCase()]) {
    problems.push("The doctor reference image must be a PNG, JPEG or WebP file.");
  }
  if (!config.clinicAccessPassword) {
    problems.push("CLINIC_ACCESS_PASSWORD must be set before paid generation can be used.");
  }
  return problems;
}
