import "server-only";
import { z } from "zod";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import type { Procedure, ProcedureContent, ProcedureSection } from "@/types/procedure";
import { getConfig } from "./config";
import { getRepository } from "./db";
import { AppError } from "./errors";

const localised = z.object({ en: z.string().min(1), hi: z.string().min(1), kn: z.string().min(1) });
const visual = z.enum([
  "preparation",
  "admission",
  "checks",
  "anaesthesia",
  "knee",
  "recovery",
  "physiotherapy",
  "wound",
  "followup",
  "gallbladder",
  "movement",
  "dressing",
]);

export const procedureContentSchema = z.object({
  slug: z.string(),
  version: z.string(),
  review: z.object({
    status: z.enum(["sample_unreviewed", "clinician_approved"]),
    reviewedBy: z.string().nullable(),
    reviewedAt: z.string().nullable(),
    notice: z.string(),
  }),
  procedureName: localised,
  greeting: z.object({ standard: localised, short: localised }),
  closing: z.object({ standard: localised, short: localised }),
  sections: z
    .array(
      z.object({
        id: z.string(),
        title: localised,
        approvedPoints: z.array(z.string()).min(1),
        narration: z.object({ standard: localised, short: localised.optional() }),
        verbatim: z.array(z.enum(["standard", "short"])).optional(),
        visual: visual.nullable(),
      }),
    )
    .min(1),
});

/** Retrieves the educational content for a procedure (database or knowledge file). */
export async function getProcedureWithContent(
  slug: string,
): Promise<Procedure & { content: ProcedureContent }> {
  const procedure = await getRepository().getProcedureBySlug(slug);
  if (!procedure) {
    throw new AppError("That procedure was not found. If you use Supabase, run the seed script.", 404);
  }
  if (!procedure.content) {
    throw new AppError(`${procedure.name} is coming soon. Only Knee Replacement is available.`, 409, {
      procedureSlug: "This procedure is not available yet.",
    });
  }
  const parsed = procedureContentSchema.safeParse(procedure.content);
  if (!parsed.success) {
    console.error("Invalid procedure content", parsed.error.issues);
    throw new AppError("The stored procedure content is invalid. Contact your administrator.", 500);
  }
  return { ...procedure, content: parsed.data };
}

/** Sections spoken in a script of the given length, in order. */
export function sectionsFor(content: ProcedureContent, length: ScriptLength): ProcedureSection[] {
  return content.sections.filter((s) => s.narration[length]);
}

export function sectionTitle(content: ProcedureContent, sectionId: string, language: LanguageCode): string | null {
  return content.sections.find((s) => s.id === sectionId)?.title[language] ?? null;
}

/** Parts of a script that always use the stored wording: the greeting and verbatim sections. */
export function fixedSectionIds(content: ProcedureContent, length: ScriptLength): Set<string> {
  return new Set(["greeting", ...sectionsFor(content, length).filter((s) => s.verbatim?.includes(length)).map((s) => s.id)]);
}

/**
 * Real (non-demo) videos may not use unreviewed content unless an operator has
 * explicitly allowed it for testing.
 */
export function assertContentUsable(
  reviewStatus: ProcedureContent["review"]["status"],
  isDemo: boolean,
): void {
  if (!isDemo && reviewStatus !== "clinician_approved" && !getConfig().allowUnreviewedContent) {
    throw new AppError(
      "This content has not been approved by a clinician, so real generation is blocked. " +
        "For testing with fictional patients only, set ALLOW_UNREVIEWED_SAMPLE_CONTENT=true.",
      409,
    );
  }
}
