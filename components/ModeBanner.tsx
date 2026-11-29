import { getConfig, isSupabaseConfigured, realGenerationProblems } from "@/lib/config";

export function ModeBanner() {
  const config = getConfig();
  const storageNote = isSupabaseConfigured(config)
    ? ""
    : " Records are saved on this computer only (Supabase is not configured).";
  if (config.demoMode) {
    return (
      <div className="banner demo" role="status">
        <strong>Demo mode.</strong> Videos are pre-made samples, not generated for the patient. Use fictional
        patient details only.{storageNote}
      </div>
    );
  }
  // Real mode is silent unless something is blocking generation.
  const problems = realGenerationProblems(config);
  if (!problems.length) return null;
  return (
    <div className="banner error" role="status">
      <strong>Generation is blocked until this is fixed:</strong>
      <ul>
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  );
}
