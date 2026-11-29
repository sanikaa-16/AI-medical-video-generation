"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { api, ApiError, newRequestId } from "@/lib/client-api";
import { SCRIPT_LENGTHS } from "@/lib/languages";
import { createScriptSchema, fieldErrors, NAME_MAX_LENGTH } from "@/lib/validation";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import type { PublicJob } from "@/types/video-job";
import { LanguageSelector } from "./LanguageSelector";
import { ProcedureSelector } from "./ProcedureSelector";

export function PatientForm({ demoMode }: { demoMode: boolean }) {
  const router = useRouter();
  const [patientName, setPatientName] = useState("");
  const [procedureSlug, setProcedureSlug] = useState("knee-replacement");
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [length, setLength] = useState<ScriptLength>("standard");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Same details => same id, so a retried or double submission reuses one job.
  const requestId = useRef<{ signature: string; id: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const signature = JSON.stringify([patientName.trim(), procedureSlug, language, length]);
    if (requestId.current?.signature !== signature) requestId.current = { signature, id: newRequestId() };
    const body = { patientName, procedureSlug, language, length, idempotencyKey: requestId.current.id };

    const checked = createScriptSchema.safeParse(body);
    if (!checked.success) {
      setErrors(fieldErrors(checked.error));
      setMessage(null);
      return;
    }
    setErrors({});
    setMessage(null);
    setBusy(true);
    try {
      const { job } = await api<{ job: PublicJob }>("/api/scripts", { body });
      router.push(`/review/${job.id}`);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fieldErrors);
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="patientName">Patient name</label>
        <input
          id="patientName"
          type="text"
          value={patientName}
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
          placeholder={demoMode ? "Use a fictional name, e.g. Sanika" : "As the patient likes to be addressed"}
          aria-invalid={Boolean(errors.patientName)}
          aria-describedby="name-help"
          onChange={(e) => setPatientName(e.target.value)}
        />
        {errors.patientName ? (
          <p className="field-error" id="name-help" role="alert">{errors.patientName}</p>
        ) : (
          <p className="muted small" id="name-help">
            Spoken exactly as typed. For Hindi or Kannada you can type the name in that script. First name is enough.
          </p>
        )}
      </div>
      <ProcedureSelector value={procedureSlug} onChange={setProcedureSlug} error={errors.procedureSlug} />
      <LanguageSelector value={language} onChange={setLanguage} />
      <fieldset className="field">
        <legend>Video length</legend>
        <div className="choices">
          {(Object.keys(SCRIPT_LENGTHS) as ScriptLength[]).map((value) => (
            <label className="choice" key={value}>
              <input type="radio" name="length" checked={length === value} onChange={() => setLength(value)} />
              <span><strong>{SCRIPT_LENGTHS[value].label}</strong></span>
            </label>
          ))}
        </div>
      </fieldset>
      {message && <div className="banner error" role="alert">{message}</div>}
      <button className="button" type="submit" disabled={busy}>
        {busy ? "Retrieving information and writing script…" : "Generate script"}
      </button>
    </form>
  );
}
