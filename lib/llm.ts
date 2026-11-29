import "server-only";
import OpenAI from "openai";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import type { ProcedureContent } from "@/types/procedure";
import type { ScriptSegment } from "@/types/video-job";
import { getConfig } from "./config";
import { LANGUAGES, SCRIPT_LENGTHS } from "./languages";
import { fixedSectionIds, sectionsFor } from "./procedure-content";
import { countWords } from "./script-text";

/** Marks where the greeting takes the name. The name is substituted on our server. */
export const NAME_PLACEHOLDER = "{{PATIENT_NAME}}";

const SYSTEM_PROMPT = `You write short spoken narration for hospital patient-education videos. The listeners are often older adults who may be anxious, so write warm, calm, plain language in short sentences, the way a kind doctor speaks.

Your only source of facts is the approved content in the request. A clinician must be able to trace every statement back to it. Do not add fasting times, medicine instructions, timelines, durations, success rates, risks, promises about outcomes, or any advice that is not in that content. Do not use numbers. If the content does not say something, leave it out.

Some parts are already written and will be spoken exactly as given: the greeting, which comes before your text, and any others listed in the request. Do not greet the listener or use any name, do not repeat what those parts say, and write your segments so they fit naturally around them.

Write in the requested language and its native script. Return one segment for each requested section id, in the order given. Text must be plain spoken words: no markdown, stage directions, brackets, or emoji.`;

const OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    segments: {
      type: "array",
      items: {
        type: "object",
        properties: { sectionId: { type: "string" }, text: { type: "string" } },
        required: ["sectionId", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["segments"],
  additionalProperties: false,
};

/** Reasoning models accept reasoning.effort; older chat models reject it. */
const supportsReasoningEffort = (model: string) => /^gpt-[56]/.test(model);

export function buildScriptRequest(content: ProcedureContent, language: LanguageCode, length: ScriptLength) {
  const range = SCRIPT_LENGTHS[length];
  const greeting = content.greeting[length][language];
  const fixed = fixedSectionIds(content, length);
  const sections = sectionsFor(content, length);
  const written = sections.filter((s) => fixed.has(s.id));
  const fixedWords = [greeting, ...written.map((s) => s.narration[length]![language])].reduce((n, t) => n + countWords(t), 0);
  const totalWords = Math.round(((range.min + range.max) / 2) * LANGUAGES[language].wordsPerSecond);
  return {
    language: LANGUAGES[language].label,
    procedure: content.procedureName[language],
    targetSpokenSeconds: `${range.min} to ${range.max}`,
    openingAlreadyWritten: greeting.replace(NAME_PLACEHOLDER, "[name]"),
    otherPartsAlreadyWritten: written.map((s) => ({ sectionId: s.id, text: s.narration[length]![language] })),
    // The budget for the model's own sections, after the fixed wording.
    approximateTotalWords: totalWords - fixedWords,
    sections: [
      ...sections.filter((s) => !fixed.has(s.id)).map((s) => ({
        sectionId: s.id,
        approvedContent: s.approvedPoints,
        referenceWording: s.narration[length]![language],
      })),
      {
        sectionId: "closing",
        approvedContent: ["Invite the patient to bring questions to their care team."],
        referenceWording: content.closing[length][language],
      },
    ],
  };
}

/** OpenAI Responses API with a strict JSON schema for the output. */
export async function generateSegmentsWithOpenAI(
  content: ProcedureContent,
  language: LanguageCode,
  length: ScriptLength,
): Promise<ScriptSegment[]> {
  const { llm } = getConfig();
  // The SDK retries connection errors, 408, 409, 429 and 5xx with backoff.
  const client = new OpenAI({ apiKey: llm.apiKey, timeout: 60_000, maxRetries: 2 });
  const response = await client.responses.create({
    model: llm.model,
    instructions: SYSTEM_PROMPT,
    input: JSON.stringify(buildScriptRequest(content, language, length), null, 2),
    // Covers reasoning tokens as well as the visible script.
    max_output_tokens: 8000,
    // Do not keep the response for later retrieval.
    store: false,
    text: { format: { type: "json_schema", name: "narration_script", strict: true, schema: OUTPUT_SCHEMA } },
    ...(supportsReasoningEffort(llm.model) ? { reasoning: { effort: "low" as const } } : {}),
  });

  if (response.status !== "completed") {
    const reason = response.incomplete_details?.reason ?? response.error?.code ?? "unknown reason";
    throw new Error(`the model did not finish (${response.status}: ${reason})`);
  }
  const refused = response.output.some(
    (item) => item.type === "message" && item.content.some((part) => part.type === "refusal"),
  );
  if (refused) throw new Error("the model declined to write the script");
  return (JSON.parse(response.output_text) as { segments: ScriptSegment[] }).segments;
}
