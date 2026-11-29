import { STAGE_LABELS, type StageRecord, type StageState } from "@/types/video-job";

const STATE_LABEL: Record<StageState, string> = {
  pending: "Waiting",
  active: "In progress",
  done: "Done",
  failed: "Failed",
};

export function GenerationProgress({ stages, isDemo }: { stages: StageRecord[]; isDemo: boolean }) {
  return (
    <ol className="progress">
      {stages.map((stage, index) => (
        <li key={stage.key} className={stage.state}>
          <span className="dot" aria-hidden>
            {stage.state === "done" ? "✓" : stage.state === "failed" ? "!" : stage.state === "active" ? "" : index + 1}
          </span>
          <span>
            <strong>{STAGE_LABELS[stage.key]}</strong>
            {isDemo && index >= 2 && <> <span className="badge warn">Demo · simulated</span></>}
            {stage.note && <span className="muted small" style={{ display: "block" }}>{stage.note}</span>}
          </span>
          <span className="small">{STATE_LABEL[stage.state]}</span>
        </li>
      ))}
    </ol>
  );
}
