/** Verified lip-sync providers and models, with their documented limits. */
export interface VideoModel {
  maxAudioSeconds: number | null;
  resolutions: string[];
}

export const VIDEO_PROVIDERS: Record<string, { defaultModel: string; models: Record<string, VideoModel> }> = {
  pruna: {
    defaultModel: "p-video-avatar",
    // Pruna advertises videos of up to 3 minutes.
    models: { "p-video-avatar": { maxAudioSeconds: 180, resolutions: ["720p", "1080p"] } },
  },
  elevenlabs: {
    defaultModel: "creatify-aurora-2",
    models: {
      "creatify-aurora-2": { maxAudioSeconds: 59.7, resolutions: ["480p", "720p", "1080p"] },
      "creatify-aurora": { maxAudioSeconds: null, resolutions: ["480p", "720p"] },
    },
  },
};

export const DOCTOR_IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
