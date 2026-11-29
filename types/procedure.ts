import type { LanguageCode } from "./patient";

export type ContentReviewStatus = "sample_unreviewed" | "clinician_approved";

export type VisualId =
  | "preparation"
  | "admission"
  | "checks"
  | "anaesthesia"
  | "knee"
  | "recovery"
  | "physiotherapy"
  | "wound"
  | "followup"
  | "gallbladder"
  | "movement"
  | "dressing";

export type Localised = Record<LanguageCode, string>;

export interface ProcedureSection {
  id: string;
  title: Localised;
  /** The facts a script may state. Nothing outside these may be added. */
  approvedPoints: string[];
  /** Pre-written narration per language; used by the template generator. */
  narration: {
    standard: Localised;
    /** Present only for sections included in the 25-30 second version. */
    short?: Localised;
  };
  /** Lengths where this narration is spoken exactly as written (never reworded by AI). */
  verbatim?: ("standard" | "short")[];
  visual: VisualId | null;
}

export interface ProcedureContent {
  slug: string;
  version: string;
  review: {
    status: ContentReviewStatus;
    reviewedBy: string | null;
    reviewedAt: string | null;
    notice: string;
  };
  procedureName: Localised;
  greeting: { standard: Localised; short: Localised };
  closing: { standard: Localised; short: Localised };
  sections: ProcedureSection[];
}

export interface Procedure {
  id: string;
  name: string;
  slug: string;
  description: string;
  available: boolean;
  content: ProcedureContent | null;
}
