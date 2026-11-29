import { STAGE_KEYS, type StageKey, type StageRecord, type StageState } from "@/types/video-job";

export function initialStages(startedAt: string, scriptedAt: string, scriptNote: string): StageRecord[] {
  return STAGE_KEYS.map((key) => {
    if (key === "retrieve") return { key, state: "done", startedAt, finishedAt: startedAt, note: null };
    if (key === "script") return { key, state: "done", startedAt, finishedAt: scriptedAt, note: scriptNote };
    return { key, state: "pending", startedAt: null, finishedAt: null, note: null };
  });
}

export function setStage(
  stages: StageRecord[],
  key: StageKey,
  state: StageState,
  note?: string | null,
): StageRecord[] {
  const now = new Date().toISOString();
  return stages.map((stage) => {
    if (stage.key !== key) return stage;
    return {
      key,
      state,
      startedAt: state === "pending" ? null : state === "active" ? now : (stage.startedAt ?? now),
      finishedAt: state === "done" || state === "failed" ? now : null,
      note: note === undefined ? stage.note : note,
    };
  });
}

export const stageOf = (stages: StageRecord[], key: StageKey) => stages.find((s) => s.key === key)!;
