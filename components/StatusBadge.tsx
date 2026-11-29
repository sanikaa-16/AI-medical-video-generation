import type { JobStatus } from "@/types/video-job";

const STATUS: Record<JobStatus, { label: string; tone: string }> = {
  script_ready: { label: "Awaiting review", tone: "warn" },
  queued: { label: "Queued", tone: "" },
  generating_audio: { label: "Narration", tone: "" },
  generating_video: { label: "Doctor video", tone: "" },
  assembling: { label: "Assembling", tone: "" },
  finalising: { label: "Finalising", tone: "" },
  completed: { label: "Completed", tone: "ok" },
  failed: { label: "Failed", tone: "bad" },
};

export function StatusBadge({ status }: { status: JobStatus }) {
  return <span className={`badge ${STATUS[status].tone}`}>{STATUS[status].label}</span>;
}
