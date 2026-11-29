import { procedureName } from "@/lib/catalogue";
import { LANGUAGES, SCRIPT_LENGTHS } from "@/lib/languages";
import type { PublicJob } from "@/types/video-job";
import { StatusBadge } from "./StatusBadge";

export function JobDetails({ job }: { job: PublicJob }) {
  return (
    <dl className="details">
      <div><dt>Patient</dt><dd>{job.patientName}</dd></div>
      <div><dt>Procedure</dt><dd>{procedureName(job.procedureSlug)}</dd></div>
      <div><dt>Language</dt><dd>{LANGUAGES[job.language].label}</dd></div>
      <div><dt>Length</dt><dd>{SCRIPT_LENGTHS[job.length].label}</dd></div>
      <div><dt>Status</dt><dd><StatusBadge status={job.status} /></dd></div>
      <div><dt>Type</dt><dd>{job.isDemo ? "Demo sample" : "Real generation"}</dd></div>
    </dl>
  );
}
