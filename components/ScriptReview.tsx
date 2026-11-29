"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client-api";
import { LANGUAGES, SCRIPT_LENGTHS } from "@/lib/languages";
import { countWords, estimateSeconds, joinSegments } from "@/lib/script-text";
import type { PublicJob, ScriptSegment, SimulatedFailureStage } from "@/types/video-job";
import { JobDetails } from "./JobDetails";

interface Props {
  initialJob: PublicJob;
  sectionTitles: Record<string, string>;
  contentNotice: string | null;
}

export function ScriptReview({ initialJob, sectionTitles, contentNotice }: Props) {
  const router = useRouter();
  const [job, setJob] = useState(initialJob);
  const [draft, setDraft] = useState<ScriptSegment[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [failAt, setFailAt] = useState("");
  const [busy, setBusy] = useState<"save" | "approve" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const editing = draft !== null;
  const segments = draft ?? job.segments;
  const text = joinSegments(segments);
  const seconds = estimateSeconds(text, LANGUAGES[job.language].wordsPerSecond);
  const range = SCRIPT_LENGTHS[job.length];
  const missingName = !text.includes(job.patientName);

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const result = await api<{ job: PublicJob }>(`/api/scripts/${job.id}`, {
        method: "PATCH",
        body: { revision: job.scriptRevision, segments: draft },
      });
      setJob(result.job);
      setDraft(null);
      setConfirmed(false); // Any change must be reviewed again.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    setBusy("approve");
    setError(null);
    try {
      await api("/api/generate", {
        body: {
          jobId: job.id,
          revision: job.scriptRevision,
          reviewConfirmed: confirmed,
          simulateFailureStage: (failAt || null) as SimulatedFailureStage | null,
        },
      });
      router.push(`/results/${job.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <section className="card"><JobDetails job={job} /></section>

      {contentNotice && <div className="banner warn"><strong>Sample content.</strong> {contentNotice}</div>}

      <section className="card" aria-labelledby="script-heading">
        <div className="page-head">
          <div>
            <h2 id="script-heading" style={{ marginBottom: 4 }}>Narration script</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {countWords(text)} words · about {seconds} seconds (target {range.min}–{range.max}) ·{" "}
              {job.scriptSource === "llm" ? "AI draft" : "Template"}
            </p>
            {job.scriptNote && <p className="muted small" style={{ margin: 0 }}>{job.scriptNote}</p>}
          </div>
          {!editing && (
            <button className="button secondary" onClick={() => setDraft(job.segments.map((s) => ({ ...s })))}>
              Edit script
            </button>
          )}
        </div>

        {segments.map((segment, index) => {
          const title =
            segment.sectionId === "greeting" ? "Greeting"
            : segment.sectionId === "closing" ? "Closing"
            : (sectionTitles[segment.sectionId] ?? segment.sectionId);
          return (
            <div className="segment" key={segment.sectionId}>
              {editing ? (
                <>
                  <label htmlFor={`segment-${segment.sectionId}`}>{title}</label>
                  <textarea
                    id={`segment-${segment.sectionId}`}
                    lang={job.language}
                    value={segment.text}
                    maxLength={400}
                    onChange={(e) =>
                      setDraft(segments.map((s, i) => (i === index ? { ...s, text: e.target.value } : s)))
                    }
                  />
                </>
              ) : (
                <>
                  <h3>{title}</h3>
                  <p lang={job.language}>{segment.text || <em className="muted">Removed</em>}</p>
                </>
              )}
            </div>
          );
        })}

        {editing && (
          <div className="actions">
            <button className="button" onClick={save} disabled={busy !== null}>
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
            <button className="button secondary" onClick={() => { setDraft(null); setError(null); }}>
              Cancel
            </button>
            <span className="muted small">Leave a section empty to remove it.</span>
          </div>
        )}
      </section>

      <section className="card soft" aria-labelledby="approve-heading">
        <h2 id="approve-heading">Approval</h2>
        {missingName && <div className="banner warn">The script no longer mentions “{job.patientName}”.</div>}
        {(seconds > range.max + 2 || seconds < range.min - 5) && (
          <div className="banner warn">
            The estimated length is outside the target. {!job.isDemo && "The video model may reject narration over its limit."}
          </div>
        )}
        {job.isDemo ? (
          <p>
            <strong>Demo:</strong> approving shows the workflow with a pre-made sample. Your script is saved but is{" "}
            <strong>not</strong> turned into audio or video.
          </p>
        ) : (
          <p><strong>This uses paid credits</strong> for narration and for the doctor video (billed per second).</p>
        )}
        <label className="check">
          <input type="checkbox" checked={confirmed} disabled={editing} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>I have read the whole script and it is correct for this patient.</span>
        </label>
        {job.isDemo && (
          <details style={{ marginBottom: 16 }}>
            <summary className="small">Demo testing controls</summary>
            <div className="field" style={{ margin: "10px 0 0" }}>
              <label htmlFor="fail">Simulate a failure at</label>
              <select id="fail" value={failAt} onChange={(e) => setFailAt(e.target.value)}>
                <option value="">No failure</option>
                <option value="narration">Narration</option>
                <option value="video">Doctor video</option>
                <option value="assembly">Captions and visuals</option>
              </select>
            </div>
          </details>
        )}
        {error && <div className="banner error" role="alert">{error}</div>}
        <button className="button" onClick={approve} disabled={!confirmed || editing || busy !== null}>
          {busy === "approve" ? "Starting…" : job.isDemo ? "Approve and run demo" : "Approve and generate audio & video"}
        </button>
        {editing && <p className="muted small" style={{ marginTop: 8 }}>Save or cancel your edits to approve.</p>}
      </section>
    </div>
  );
}
