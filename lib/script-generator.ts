import "server-only";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import type { ProcedureContent } from "@/types/procedure";
import type { ScriptSegment, ScriptSource } from "@/types/video-job";
import { getConfig } from "./config";
import { LANGUAGES, SCRIPT_LENGTHS } from "./languages";
import { generateSegmentsWithOpenAI, NAME_PLACEHOLDER } from "./llm";
import { fixedSectionIds, sectionsFor } from "./procedure-content";
import { estimateSeconds, joinSegments } from "./script-text";
import { SCRIPT_MAX_LENGTH } from "./validation";

export interface ScriptRequest {
  patientName: string;
  content: ProcedureContent;
  language: LanguageCode;
  length: ScriptLength;
}

export interface GeneratedScript {
  segments: ScriptSegment[];
  script: string;
  source: ScriptSource;
  note: string;
}

export function templateSegments(
  content: ProcedureContent,
  language: LanguageCode,
  length: ScriptLength,
): ScriptSegment[] {
  return [
    { sectionId: "greeting", text: content.greeting[length][language] },
    ...sectionsFor(content, length).map((s) => ({ sectionId: s.id, text: s.narration[length]![language] })),
    { sectionId: "closing", text: content.closing[length][language] },
  ];
}

const NATIVE_SCRIPT: Partial<Record<LanguageCode, RegExp>> = {
  hi: /\p{Script=Devanagari}/gu,
  kn: /\p{Script=Kannada}/gu,
};

/**
 * Deterministic guardrails on model output. These cannot prove a script is
 * clinically correct (staff review does that), but they reject obvious drift.
 */
export function validateModelSegments(
  segments: ScriptSegment[],
  request: Omit<ScriptRequest, "patientName">,
): string | null {
  const { content, language, length } = request;
  const expected = templateSegments(content, language, length).map((s) => s.sectionId);
  if (segments.map((s) => s.sectionId).join() !== expected.join()) return "sections did not match the knowledge base";
  if (segments.some((s) => !s.text.trim())) return "a section was empty";
  const full = joinSegments(segments);
  if (full.split(NAME_PLACEHOLDER).length !== 2 || !segments[0].text.includes(NAME_PLACEHOLDER)) {
    return "the patient name placeholder was not used exactly once in the greeting";
  }
  const spoken = full.replace(NAME_PLACEHOLDER, "");
  if (/[{}\\<>[\]*#]/.test(spoken)) return "the text contained markup";
  if (/\p{Nd}/u.test(spoken)) return "the text contained numbers, which the approved content does not";
  const letters = spoken.match(/\p{L}/gu)?.length ?? 0;
  const native = NATIVE_SCRIPT[language];
  // \p{Script=...} also counts vowel signs, so compare against letters generously.
  if (native && (spoken.match(native)?.length ?? 0) < letters * 0.8) return "the text was not in the requested language";
  const range = SCRIPT_LENGTHS[length];
  const seconds = estimateSeconds(full, LANGUAGES[language].wordsPerSecond);
  if (seconds < range.min * 0.75 || seconds > range.max * 1.2) return `the length was about ${seconds} seconds`;
  if (full.length > SCRIPT_MAX_LENGTH) return "the text was too long";
  return null;
}

const personalise = (segments: ScriptSegment[], name: string): ScriptSegment[] =>
  // A replacer function stops "$" sequences in a name being interpreted.
  segments.map((s) => ({ ...s, text: s.text.replaceAll(NAME_PLACEHOLDER, () => name).trim() }));

export async function generateScript(request: ScriptRequest): Promise<GeneratedScript> {
  const { patientName, content, language, length } = request;
  const { llm } = getConfig();

  const finish = (segments: ScriptSegment[], source: ScriptSource, note: string): GeneratedScript => {
    const personalised = personalise(segments, patientName);
    return { segments: personalised, script: joinSegments(personalised), source, note };
  };
  const fallback = (reason: string) =>
    finish(templateSegments(content, language, length), "template", `Built from the approved template. ${reason}`);

  if (llm.provider === "template") return fallback("AI writing is turned off (SCRIPT_PROVIDER=template).");
  if (!llm.apiKey) return fallback("No LLM API key is configured.");

  try {
    const drafted = await generateSegmentsWithOpenAI(content, language, length);
    // The greeting and verbatim sections keep the knowledge-base wording; the model writes the rest.
    const template = templateSegments(content, language, length);
    const fixed = fixedSectionIds(content, length);
    const asked = template.filter((s) => !fixed.has(s.sectionId)).map((s) => s.sectionId);
    if (drafted.map((s) => s.sectionId).join() !== asked.join()) {
      return fallback("The AI draft was rejected because sections did not match the knowledge base.");
    }
    const segments = template.map((s) => (fixed.has(s.sectionId) ? s : drafted.find((d) => d.sectionId === s.sectionId)!));
    const problem = validateModelSegments(segments, request);
    if (problem) return fallback(`The AI draft was rejected because ${problem}.`);
    return finish(segments, "llm", `Greeting and fixed wording kept as stored; the rest drafted by ${llm.model}. Check every sentence.`);
  } catch (error) {
    // Name only: SDK error messages can include request details.
    console.error("LLM script generation failed:", error instanceof Error ? `${error.name}: ${error.message}` : error);
    return fallback("The AI service was unavailable.");
  }
}
