"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import type { ShareDetails } from "@/lib/share";
import { ACTIVE_STATUSES, type PublicJob } from "@/types/video-job";
import { GenerationProgress } from "./GenerationProgress";
import { JobDetails } from "./JobDetails";
import { SharePanel } from "./SharePanel";
import { VideoPlayer } from "./VideoPlayer";

const POLL_MS = 2000;

/** Progress and results. State comes from the server, so refreshing is safe. */
export function JobView({ initialJob, share }: { initialJob: PublicJob; share: ShareDetails | null }) {
  const router = useRouter();
  const [job, setJob] = useState(initialJob);
  const [pollError, setPollError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = ACTIVE_STATUSES.includes(job.status);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    // setTimeout chaining: a slow response never overlaps the next request.
    const poll = async () => {
      try {
        const result = await api<{ job: PublicJob }>(`/api/jobs/${job.id}`);
        if (cancelled) return;
        setJob(result.job);
        setPollError(null);
      } catch (error) {
        if (!cancelled) setPollError((error as Error).message);
      }
      if (!cancelled) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, job.id]);

  async function recover(action: "retry" | "review") {
    setBusy(true);
    setActionError(null);
    try {
      const result = await api<{ job: PublicJob }>(`/api/jobs/${job.id}/retry`, { body: { action } });
      if (action === "review") router.push(`/review/${job.id}`);
      else setJob(result.job);
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const videoUrl = `/api/media/${job.id}/video`;
  const mayRebill = !job.isDemo && job.errorStage === "video" && !job.providerJobId;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {job.status === "completed" ? (job.isDemo ? "Demo preview ready" : "Video ready")
              : job.status === "failed" ? "Generation stopped"
              : job.isDemo ? "Running demo" : "Generating video"}
          </h1>
          <p className="muted" aria-live="polite">
            {active ? "You can leave this page; progress is saved." : " "}
          </p>
        </div>
        <Link className="button secondary" href="/generate">+ New patient video</Link>
      </div>

      {pollError && <div className="banner warn" role="status">Reconnecting… {pollError}</div>}

      {job.status === "failed" && (
        <div className="banner error" role="alert">
          <p><strong>{job.errorMessage}</strong></p>
          {mayRebill && <p>Retrying may create a new billable video request.</p>}
          <div className="actions">
            <button className="button" onClick={() => recover("retry")} disabled={busy}>Retry</button>
            <button className="button secondary" onClick={() => recover("review")} disabled={busy}>Edit script</button>
          </div>
          {actionError && <p>{actionError}</p>}
        </div>
      )}

      {job.status === "completed" ? (
        <div className="result-grid">
          <div>
            {job.isDemo && (
              <div className="banner demo">
                <strong>Demo sample video.</strong> It was not generated from this script or for {job.patientName}.
              </div>
            )}
            <VideoPlayer src={videoUrl} label={job.isDemo ? "Demo sample video" : `Video for ${job.patientName}`} />
          </div>
          <div>
            <section className="card">
              <JobDetails job={job} />
              <div className="actions" style={{ marginTop: 18 }}>
                <a className="button" href={`${videoUrl}?download=1`}>
                  Download {job.isDemo ? "sample " : ""}MP4
                </a>
              </div>
            </section>
            <SharePanel jobId={job.id} initialShare={share} />
            <details className="card">
              <summary><strong>Approved script</strong></summary>
              <p lang={job.language} style={{ marginTop: 12 }}>{job.script}</p>
            </details>
            <details className="card">
              <summary><strong>Generation steps</strong></summary>
              <GenerationProgress stages={job.stages} isDemo={job.isDemo} />
            </details>
          </div>
        </div>
      ) : (
        <div className="stack">
          <section className="card"><JobDetails job={job} /></section>
          <section className="card">
            <h2>Progress</h2>
            <GenerationProgress stages={job.stages} isDemo={job.isDemo} />
          </section>
        </div>
      )}
    </>
  );
}
