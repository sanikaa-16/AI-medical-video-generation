import type { LanguageCode, ScriptLength } from "@/types/patient";

/** To add a language: extend LanguageCode, add it here, translate the knowledge
 *  file, add a caption font, and (for real generation) check TTS model support. */
export interface LanguageDefinition {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
  /** Approximate calm narration speed, used only for duration estimates. */
  wordsPerSecond: number;
  captionFont: { family: string; file: string };
  /** Default ElevenLabs model. Multilingual v2 does not list Kannada; v3 does. */
  defaultTtsModel: string;
  maxCaptionLineLength: number;
}

export const LANGUAGES: Record<LanguageCode, LanguageDefinition> = {
  en: {
    code: "en",
    label: "English",
    nativeLabel: "English",
    wordsPerSecond: 2.3,
    captionFont: { family: "Noto Sans", file: "NotoSans-Bold.ttf" },
    defaultTtsModel: "eleven_multilingual_v2",
    maxCaptionLineLength: 26,
  },
  hi: {
    code: "hi",
    label: "Hindi",
    nativeLabel: "हिन्दी",
    wordsPerSecond: 2.3,
    captionFont: { family: "Noto Sans Devanagari", file: "NotoSansDevanagari-Bold.ttf" },
    defaultTtsModel: "eleven_multilingual_v2",
    maxCaptionLineLength: 26,
  },
  kn: {
    code: "kn",
    label: "Kannada",
    nativeLabel: "ಕನ್ನಡ",
    wordsPerSecond: 1.7,
    captionFont: { family: "Noto Sans Kannada", file: "NotoSansKannada-Bold.ttf" },
    defaultTtsModel: "eleven_v3",
    maxCaptionLineLength: 22,
  },
};

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[];

export const SCRIPT_LENGTHS: Record<ScriptLength, { label: string; min: number; max: number }> = {
  standard: { label: "Long (40–65 seconds)", min: 40, max: 65 },
  short: { label: "Short (20–25 seconds)", min: 20, max: 25 },
};
