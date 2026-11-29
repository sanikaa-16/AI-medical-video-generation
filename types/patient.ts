export type LanguageCode = "en" | "hi" | "kn";

/** "short" is 20-25 seconds; "standard" is the long 40-65 second version. */
export type ScriptLength = "standard" | "short";

export interface PatientRequest {
  patientName: string;
  procedureSlug: string;
  language: LanguageCode;
  length: ScriptLength;
}
