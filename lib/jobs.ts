/** Application actions on video jobs, used by the API routes and pages. */
import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { PatientRequest } from "@/types/patient";
import type { PublicJob, ScriptSegment, SimulatedFailureStage, StageKey, JobStatus, VideoJob } from "@/types/video-job";
import { getConfig, realGenerationProblems } from "./config";
import { getRepository } from "./db";
import { AppError } from "./errors";
import { assertContentUsable, getProcedureWithContent } from "./procedure-content";
import { generateScript } from "./script-generator";
import { joinSegments } from "./script-text";
import { setStage, initialStages } from "./stages";
import { SCRIPT_MAX_LENGTH } from "./validation";

export function toPublicJob(job: VideoJob): PublicJob {
  const {
    audioPath,
    doctorVideoPath,
    videoPath,
    audioAlignment,
    idempotencyKey,
    lockToken,
    lockExpiresAt,
    shareToken,
    ...rest
  } = job;
  void [doctorVideoPath, audioAlignment, idempotencyKey, lockToken, lockExpiresAt, shareToken];
  return { ...rest, hasAudio: Boolean(audioPath), hasVideo: job.status === "completed" && Boolean(videoPath) };
}

export async function requireJob(id: string): Promise<VideoJob> {
  const job = await getRepository().getJob(id);
  if (!job) throw new AppError("That video request was not found.", 404);
  return job;
}

const inFlight = new Map<string, Promise<VideoJob>>();

function assertSameRequest(job: VideoJob, input: PatientRequest): VideoJob {
  if (
    job.patientName !== input.patientName ||
    job.procedureSlug !== input.procedureSlug ||
    job.language !== input.language ||
    job.length !== input.length
  ) {
    throw new AppError("This request id was already used for different details. Reload the page.", 409);
  }
  return job;
}

async function buildDraft(input: PatientRequest, idempotencyKey: string): Promise<VideoJob> {
  const repository = getRepository();
  const existing = await repository.getJobByIdempotencyKey(idempotencyKey);
  if (existing) return existing;

  const startedAt = new Date().toISOString();
  const procedure = await getProcedureWithContent(input.procedureSlug);
  const generated = await generateScript({ ...input, content: procedure.content });
  const now = new Date().toISOString();
  const draft: VideoJob = {
    id: randomUUID(),
    patientName: input.patientName,
    procedureId: procedure.id,
    procedureSlug: procedure.slug,
    language: input.language,
    length: input.length,
    script: generated.script,
    segments: generated.segments,
    scriptSource: generated.source,
    scriptNote: generated.note,
    scriptRevision: 1,
    contentVersion: procedure.content.version,
    contentReviewStatus: procedure.content.review.status,
    status: "script_ready",
    stages: initialStages(startedAt, now, generated.note),
    errorMessage: null,
    errorStage: null,
    isDemo: getConfig().demoMode,
    idempotencyKey,
    approvedAt: null,
    audioPath: null,
    audioAlignment: null,
    audioDurationSeconds: null,
    videoProvider: null,
    providerJobId: null,
    providerSubmitStartedAt: null,
    providerPollCount: 0,
    nextPollAt: null,
    doctorVideoPath: null,
    videoPath: null,
    shareToken: null,
    shareExpiresAt: null,
    lockToken: null,
    lockExpiresAt: null,
    simulateFailureStage: null,
    createdAt: now,
    updatedAt: now,
  };
  return (await repository.createJob(draft)).job;
}

/** Creates a script draft. Repeating a request never creates a second job. */
export async function createScriptJob(input: PatientRequest, idempotencyKey: string): Promise<VideoJob> {
  let pending = inFlight.get(idempotencyKey);
  if (!pending) {
    pending = buildDraft(input, idempotencyKey).finally(() => inFlight.delete(idempotencyKey));
    inFlight.set(idempotencyKey, pending);
  }
  return assertSameRequest(await pending, input);
}

const STALE = "This script changed or was already approved. Reload the page.";

export async function updateScript(id: string, revision: number, segments: ScriptSegment[]): Promise<VideoJob> {
  const job = await requireJob(id);
  const expected = job.segments.map((s) => s.sectionId).join();
  if (segments.map((s) => s.sectionId).join() !== expected) {
    throw new AppError("The script sections do not match. Reload the page.", 409);
  }
  const script = joinSegments(segments);
  if (!segments[0].text) throw new AppError("The greeting cannot be empty.", 400);
  if (script.length > SCRIPT_MAX_LENGTH) {
    throw new AppError(`The script must be ${SCRIPT_MAX_LENGTH} characters or fewer.`, 400);
  }
  const updated = await getRepository().updateJob(
    id,
    { segments, script, scriptRevision: revision + 1 },
    { status: ["script_ready"], scriptRevision: revision },
  );
  if (!updated) throw new AppError(STALE, 409);
  return updated;
}

/** The only way a job enters generation: explicit staff approval of one revision. */
export async function approveJob(
  id: string,
  revision: number,
  simulateFailureStage: SimulatedFailureStage | null = null,
): Promise<VideoJob> {
  const job = await requireJob(id);
  if (job.scriptRevision !== revision) throw new AppError(STALE, 409);
  if (job.status !== "script_ready") return job; // Double click: already started.
  if (!job.isDemo) {
    const config = getConfig();
    if (config.demoMode) {
      throw new AppError("This draft was made for real generation, but DEMO_MODE is now on. Create a new one.", 409);
    }
    const problems = realGenerationProblems(config);
    if (problems.length) throw new AppError(`Real generation is not configured: ${problems.join(" ")}`, 409);
    assertContentUsable(job.contentReviewStatus, false);
  }
  const updated = await getRepository().updateJob(
    id,
    {
      status: "queued",
      approvedAt: new Date().toISOString(),
      simulateFailureStage: job.isDemo ? simulateFailureStage : null,
    },
    { status: ["script_ready"], scriptRevision: revision },
  );
  return updated ?? requireJob(id);
}

const STATUS_FOR_STAGE: Partial<Record<StageKey, JobStatus>> = {
  narration: "generating_audio",
  video: "generating_video",
  assembly: "assembling",
  finalise: "finalising",
};

/** Resumes from the failed stage, reusing anything already paid for. */
export async function retryJob(id: string): Promise<VideoJob> {
  const job = await requireJob(id);
  if (job.status !== "failed" || !job.errorStage) return job;
  const updated = await getRepository().updateJob(
    id,
    {
      status: STATUS_FOR_STAGE[job.errorStage]!,
      stages: setStage(job.stages, job.errorStage, "active", null),
      errorMessage: null,
      errorStage: null,
      simulateFailureStage: null,
      // An interrupted submission is cleared only by this deliberate action.
      providerSubmitStartedAt: job.providerJobId ? job.providerSubmitStartedAt : null,
      nextPollAt: null,
    },
    { status: ["failed"] },
  );
  return updated ?? requireJob(id);
}

/** Discards generated media and returns a failed job to script review. */
export async function returnToReview(id: string): Promise<VideoJob> {
  const job = await requireJob(id);
  if (job.status !== "failed") throw new AppError("Only a failed video can be sent back to review.", 409);
  let stages = job.stages;
  for (const key of ["narration", "video", "assembly", "finalise"] as const) {
    stages = setStage(stages, key, "pending", null);
  }
  const updated = await getRepository().updateJob(
    id,
    {
      status: "script_ready",
      stages,
      scriptRevision: job.scriptRevision + 1,
      approvedAt: null,
      errorMessage: null,
      errorStage: null,
      simulateFailureStage: null,
      audioPath: null,
      audioAlignment: null,
      audioDurationSeconds: null,
      videoProvider: null,
      providerJobId: null,
      providerSubmitStartedAt: null,
      providerPollCount: 0,
      nextPollAt: null,
      doctorVideoPath: null,
      videoPath: null,
    },
    { status: ["failed"] },
  );
  if (!updated) throw new AppError(STALE, 409);
  return updated;
}

/** Links are created only on request, after staff can watch the finished video. */
export async function createShareLink(id: string): Promise<VideoJob> {
  const job = await requireJob(id);
  if (job.status !== "completed") throw new AppError("The video is not finished yet.", 409);
  if (isShareActive(job)) return job;
  const ttl = getConfig().shareLinkTtlDays * 86_400_000;
  const updated = await getRepository().updateJob(
    id,
    { shareToken: randomBytes(32).toString("base64url"), shareExpiresAt: new Date(Date.now() + ttl).toISOString() },
    { status: ["completed"] },
  );
  if (!updated) throw new AppError("Could not create the link. Try again.", 409);
  return updated;
}

export async function revokeShareLink(id: string): Promise<VideoJob> {
  await requireJob(id);
  const updated = await getRepository().updateJob(id, { shareToken: null, shareExpiresAt: null });
  return updated ?? requireJob(id);
}

export function isShareActive(job: VideoJob): boolean {
  return Boolean(job.shareToken && job.shareExpiresAt && Date.parse(job.shareExpiresAt) > Date.now());
}

export async function findSharedJob(token: string): Promise<VideoJob | null> {
  const job = await getRepository().getJobByShareToken(token);
  return job && job.status === "completed" && job.videoPath && isShareActive(job) ? job : null;
}
