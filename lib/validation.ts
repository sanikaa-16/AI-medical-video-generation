import { z } from "zod";
import { PROCEDURE_CATALOGUE } from "./catalogue";

export const NAME_MAX_LENGTH = 60;
export const SEGMENT_MAX_LENGTH = 400;
export const SCRIPT_MAX_LENGTH = 1500;

/** Letters and combining marks in any script, plus spaces . ' ’ - */
const NAME_PATTERN = /^[\p{L}][\p{L}\p{M}‌‍ .'’-]*$/u;

export const patientNameSchema = z
  .string({ error: "Enter the patient's name." })
  .transform((v) => v.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Enter the patient's name.")
      .max(NAME_MAX_LENGTH, `Name must be ${NAME_MAX_LENGTH} characters or fewer.`)
      .regex(NAME_PATTERN, "Use letters, spaces, full stops, apostrophes or hyphens only."),
  );

const slugs = PROCEDURE_CATALOGUE.map((p) => p.slug);

export const createScriptSchema = z.object({
  patientName: patientNameSchema,
  procedureSlug: z.enum(slugs as [string, ...string[]], { error: "Choose a procedure." }),
  language: z.enum(["en", "hi", "kn"], { error: "Choose a language." }),
  length: z.enum(["standard", "short"], { error: "Choose a video length." }),
  idempotencyKey: z.uuid({ error: "Missing request id. Reload the page and try again." }),
});

const scriptText = z
  .string()
  .transform((v) => v.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .max(SEGMENT_MAX_LENGTH, `Each section must be ${SEGMENT_MAX_LENGTH} characters or fewer.`)
      // Braces and backslashes are control syntax in caption files; < > are never needed.
      .regex(/^[^{}\\<>\u0000-\u001F]*$/, "Remove the characters { } \\ < > from the script."),
  );

export const updateScriptSchema = z.object({
  revision: z.number().int().positive(),
  segments: z
    .array(z.object({ sectionId: z.string().min(1).max(40), text: scriptText }))
    .min(1)
    .max(20),
});

export const approveSchema = z.object({
  jobId: z.uuid(),
  revision: z.number().int().positive(),
  reviewConfirmed: z.literal(true, { error: "Confirm that you have reviewed the script." }),
  simulateFailureStage: z.enum(["narration", "video", "assembly"]).nullish(),
});

export const jobIdSchema = z.uuid();
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] ??= issue.message;
  }
  return out;
}
