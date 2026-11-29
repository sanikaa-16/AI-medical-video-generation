import Link from "next/link";
import { procedureName } from "@/lib/catalogue";
import { LANGUAGES } from "@/lib/languages";
import type { VideoJob } from "@/types/video-job";
import { StatusBadge } from "./StatusBadge";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function VideoHistory({ jobs }: { jobs: VideoJob[] }) {
  if (!jobs.length) {
    return (
      <div className="empty">
        <p>No videos yet.</p>
        <Link className="button" href="/generate">Create the first video</Link>
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Patient</th>
            <th scope="col">Procedure</th>
            <th scope="col">Language</th>
            <th scope="col">Created</th>
            <th scope="col">Status</th>
            <th scope="col">Open</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id}>
              <td><strong>{job.patientName}</strong></td>
              <td>{procedureName(job.procedureSlug)}</td>
              <td>{LANGUAGES[job.language].label}</td>
              <td className="small">{formatDate(job.createdAt)}</td>
              <td>
                <StatusBadge status={job.status} /> {job.isDemo && <span className="badge warn">Demo</span>}
              </td>
              <td>
                {job.status === "script_ready" ? (
                  <Link href={`/review/${job.id}`}>Review script</Link>
                ) : (
                  <Link href={`/results/${job.id}`}>{job.status === "completed" ? "View video" : "View status"}</Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
