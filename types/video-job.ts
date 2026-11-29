import type { LanguageCode, ScriptLength } from "./patient";
import type { ContentReviewStatus } from "./procedure";

export type JobStatus =
  | "script_ready"
  | "queued"
  | "generating_audio"
  | "generating_video"
  | "assembling"
  | "finalising"
  | "completed"
  | "failed";

export const ACTIVE_STATUSES: readonly JobStatus[] = [
  "queued",
  "generating_audio",
  "generating_video",
  "assembling",
  "finalising",
];

export type StageKey = "retrieve" | "script" | "narration" | "video" | "assembly" | "finalise";

export const STAGE_KEYS: readonly StageKey[] = [
  "retrieve",
  "script",
  "narration",
  "video",
  "assembly",
  "finalise",
];

export const STAGE_LABELS: Record<StageKey, string> = {
  retrieve: "Retrieving procedure information",
  script: "Generating personalised script",
  narration: "Generating narration",
  video: "Generating doctor video",
  assembly: "Adding captions and supporting visuals",
  finalise: "Finalising video",
};

export type StageState = "pending" | "active" | "done" | "failed";

export interface StageRecord {
  key: StageKey;
  state: StageState;
  startedAt: string | null;
  finishedAt: string | null;
  note: string | null;
}

export interface ScriptSegment {
  /** "greeting", "closing", or a procedure section id. */
  sectionId: string;
  text: string;
}

export interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

export type ScriptSource = "llm" | "template";

export type SimulatedFailureStage = "narration" | "video" | "assembly";

export interface VideoJob {
  id: string;
  patientName: string;
  procedureId: string;
  procedureSlug: string;
  language: LanguageCode;
  length: ScriptLength;
  script: string;
  segments: ScriptSegment[];
  scriptSource: ScriptSource;
  scriptNote: string | null;
  scriptRevision: number;
  contentVersion: string;
  contentReviewStatus: ContentReviewStatus;
  status: JobStatus;
  stages: StageRecord[];
  errorMessage: string | null;
  errorStage: StageKey | null;
  isDemo: boolean;
  idempotencyKey: string;
  approvedAt: string | null;
  /** Storage object keys (never public URLs). */
  audioPath: string | null;
  audioAlignment: Alignment | null;
  audioDurationSeconds: number | null;
  videoProvider: string | null;
  providerJobId: string | null;
  /** Set just before a billable submission; guards against double submission. */
  providerSubmitStartedAt: string | null;
  providerPollCount: number;
  nextPollAt: string | null;
  doctorVideoPath: string | null;
  videoPath: string | null;
  shareToken: string | null;
  shareExpiresAt: string | null;
  lockToken: string | null;
  lockExpiresAt: string | null;
  simulateFailureStage: SimulatedFailureStage | null;
  createdAt: string;
  updatedAt: string;
}

/** What the browser is allowed to see: no storage keys, locks, or tokens. */
export type PublicJob = Omit<
  VideoJob,
  | "audioPath"
  | "doctorVideoPath"
  | "videoPath"
  | "audioAlignment"
  | "idempotencyKey"
  | "lockToken"
  | "lockExpiresAt"
  | "shareToken"
> & {
  hasAudio: boolean;
  hasVideo: boolean;
};
