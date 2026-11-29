import "server-only";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ACTIVE_STATUSES, type JobStatus, type StageKey, type VideoJob } from "@/types/video-job";
import { getConfig, realGenerationProblems } from "./config";
import { getRepository } from "./db";
import type { JobPatch } from "./db/repository";
import { demoAssetPath } from "./demo-assets";
import { synthesiseNarration } from "./elevenlabs";
import { AppError } from "./errors";
import { probeDuration } from "./ffmpeg";
import { SCRIPT_LENGTHS } from "./languages";
import { ProviderHttpError } from "./provider-error";
import { DOCTOR_IMAGE_TYPES } from "./video-models";
import { assertContentUsable, getProcedureWithContent } from "./procedure-content";
import { setStage, stageOf } from "./stages";
import { copyOut, getStorage, jobKey } from "./storage";
import { assembleVideo } from "./video-assembler";
import { getVideoProvider, SubmissionRejectedError, type VideoProvider } from "./video-provider";

/**
 * A resumable state machine. Every step reads persisted state, does one unit of
 * work and saves the result, so a page refresh or server restart loses nothing.
 * A time-limited lease ensures only one worker processes a job at a time.
 */
const LEASE_MS = 90_000;
const HEARTBEAT_MS = 25_000;

export const VIDEO_PROMPT =
  "A friendly doctor looks directly into the camera and speaks calmly and reassuringly, with natural " +
  "expressions and small head movements. The camera is completely still and the plain background never changes.";

export const SUBMISSION_UNKNOWN =
  "The video request was interrupted, so we cannot tell whether the provider created a (billable) job. " +
  "Check your video provider's dashboard before retrying.";

class LeaseLostError extends Error {}

type Save = (patch: JobPatch) => Promise<VideoJob>;
/** The next job state, or "wait" when there is nothing to do yet. */
type StepResult = VideoJob | "wait";

const STAGE_FOR_STATUS: Partial<Record<JobStatus, StageKey>> = {
  queued: "narration",
  generating_audio: "narration",
  generating_video: "video",
  assembling: "assembly",
  finalising: "finalise",
};

const elapsed = (since: string | null) => (since ? Date.now() - Date.parse(since) : 0);

/** Demo stages take a short, fixed time so progress is visible. */
const demoStillRunning = (job: VideoJob, stage: StageKey) =>
  job.isDemo && elapsed(stageOf(job.stages, stage).startedAt) < getConfig().demoStageDelayMs;

function simulateFailure(job: VideoJob, stage: VideoJob["simulateFailureStage"]): void {
  if (job.isDemo && job.simulateFailureStage === stage) {
    throw new AppError("Simulated failure (demo control). Press Retry to continue.", 500);
  }
}

/** Real, billable work only runs when this server is in real mode and configured. */
function assertRealGenerationAllowed(job: VideoJob): void {
  if (job.isDemo) return;
  const config = getConfig();
  if (config.demoMode) {
    throw new AppError("This job needs real generation, but DEMO_MODE is on. No credits were spent.", 409);
  }
  const problems = realGenerationProblems(config);
  if (problems.length) throw new AppError(`Real generation is not configured: ${problems.join(" ")}`, 500);
  assertContentUsable(job.contentReviewStatus, false);
}

async function withTempDir<T>(task: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "job-"));
  try {
    return await task(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function narrationStep(job: VideoJob, save: Save): Promise<StepResult> {
  const storage = getStorage();
  const key = jobKey(job.id, "narration.mp3");
  let patch: JobPatch = {};

  if (!job.audioPath) {
    if (demoStillRunning(job, "narration")) return "wait";
    simulateFailure(job, "narration");
    let audio: Buffer;
    if (job.isDemo) {
      audio = await readFile(/* turbopackIgnore: true */ demoAssetPath(job.procedureSlug, job.language, job.length, "mp3"));
    } else {
      assertRealGenerationAllowed(job);
      const narration = await synthesiseNarration(job.script, job.language);
      audio = narration.audio;
      patch.audioAlignment = narration.alignment;
    }
    await storage.put(key, audio, "audio/mpeg");
    const duration = await withTempDir(async (dir) => {
      const file = path.join(dir, "narration.mp3");
      await writeFile(file, audio);
      return probeDuration(file);
    });
    patch = { ...patch, audioPath: key, audioDurationSeconds: duration };
  }

  const seconds = patch.audioDurationSeconds ?? job.audioDurationSeconds ?? 0;
  const target = SCRIPT_LENGTHS[job.length];
  const note = job.isDemo
    ? "Simulated: a pre-recorded sample was attached. Your script was not voiced."
    : `Narration is ${Math.round(seconds)} seconds (target ${target.min}–${target.max}).`;
  let stages = setStage(job.stages, "narration", "done", note);
  stages = setStage(stages, "video", "active", null);
  return save({ ...patch, stages, status: "generating_video" });
}

async function submitVideo(job: VideoJob, provider: VideoProvider, save: Save): Promise<StepResult> {
  if (job.providerSubmitStartedAt) throw new AppError(SUBMISSION_UNKNOWN, 409);
  assertRealGenerationAllowed(job);

  const duration = job.audioDurationSeconds ?? 0;
  const limit = provider.capabilities.maxAudioSeconds;
  if (limit !== null && duration > limit) {
    throw new AppError(
      `The narration is ${duration.toFixed(1)} seconds, but the video model accepts at most ${limit}. ` +
        "Use “Edit script” to shorten it. No video credits were spent.",
      409,
    );
  }

  const imagePath = getConfig().video.doctorImagePath;
  const extension = path.extname(imagePath).toLowerCase();
  const request = job.isDemo
    ? null
    : {
        doctorImage: {
          bytes: await readFile(/* turbopackIgnore: true */ imagePath),
          mimeType: DOCTOR_IMAGE_TYPES[extension],
        },
        narrationAudio: {
          bytes: await getStorage().get(job.audioPath!),
          mimeType: "audio/mpeg",
          durationSeconds: duration,
        },
        prompt: VIDEO_PROMPT,
        aspectRatio: "9:16" as const,
        durationSeconds: duration,
        language: job.language,
      };

  // Persist the intent before the billable call (see SUBMISSION_UNKNOWN).
  const marked = await save({ providerSubmitStartedAt: new Date().toISOString() });
  let result;
  try {
    // The demo provider ignores the request entirely.
    result = await provider.submit(request!);
  } catch (error) {
    if (error instanceof SubmissionRejectedError) {
      await save({ providerSubmitStartedAt: null });
      throw error;
    }
    console.error("Video submission failed:", error);
    throw new AppError(SUBMISSION_UNKNOWN, 502);
  }
  await save({
    providerJobId: result.providerJobId,
    videoProvider: provider.id,
    providerPollCount: 0,
    nextPollAt: new Date(Date.now() + provider.capabilities.minPollIntervalMs).toISOString(),
    stages: setStage(
      marked.stages,
      "video",
      "active",
      job.isDemo ? "Simulated: no AI video is being generated." : `Submitted to ${provider.displayName}.`,
    ).map((s) => (s.key === "video" ? { ...s, startedAt: stageOf(marked.stages, "video").startedAt } : s)),
  });
  return "wait";
}

async function videoStep(job: VideoJob, save: Save): Promise<StepResult> {
  let doctorVideoPath = job.doctorVideoPath;

  if (!doctorVideoPath) {
    const provider = getVideoProvider({
      demo: job.isDemo,
      procedureSlug: job.procedureSlug,
      language: job.language,
      length: job.length,
    });
    if (!job.providerJobId) return submitVideo(job, provider, save);
    if (demoStillRunning(job, "video")) return "wait";
    if (job.nextPollAt && Date.parse(job.nextPollAt) > Date.now()) return "wait";
    simulateFailure(job, "video");
    assertRealGenerationAllowed(job);

    const { timeoutMinutes } = getConfig().video;
    const pollCount = job.providerPollCount + 1;
    // Documented guidance: start at 10 s, then back off to about a minute.
    const interval = Math.min(60_000, provider.capabilities.minPollIntervalMs * 2 ** Math.floor(pollCount / 6));
    const later = () =>
      save({ providerPollCount: pollCount, nextPollAt: new Date(Date.now() + interval).toISOString() });
    const timedOut = elapsed(stageOf(job.stages, "video").startedAt) > timeoutMinutes * 60_000;

    let result;
    try {
      result = await provider.getStatus(job.providerJobId);
    } catch (error) {
      const permanent = error instanceof ProviderHttpError && error.httpStatus < 500 && error.httpStatus !== 429;
      if (permanent || timedOut) throw error;
      console.warn("Status check failed, will retry:", error instanceof Error ? error.message : error);
      await later();
      return "wait";
    }

    if (result.status === "failed") {
      // The provider job is finished; a retry must submit a new one.
      await save({ providerJobId: null, providerSubmitStartedAt: null });
      throw new AppError(`The video provider reported a failure (${result.errorMessage}).`, 502);
    }
    if (result.status !== "completed") {
      if (timedOut) {
        throw new AppError(
          `The video was not ready after ${timeoutMinutes} minutes. Retry resumes checking the same job.`,
          504,
        );
      }
      await later();
      return "wait";
    }
    const bytes = await provider.download(result);
    doctorVideoPath = jobKey(job.id, "doctor.mp4");
    await getStorage().put(doctorVideoPath, bytes, "video/mp4");
  }

  let stages = setStage(
    job.stages,
    "video",
    "done",
    job.isDemo ? "Simulated: a pre-built demo sample was used." : "Doctor video received.",
  );
  stages = setStage(stages, "assembly", "active", null);
  return save({ doctorVideoPath, stages, status: "assembling" });
}

async function assemblyStep(job: VideoJob, save: Save): Promise<StepResult> {
  if (demoStillRunning(job, "assembly")) return "wait";
  simulateFailure(job, "assembly");
  let videoPath = job.videoPath;
  let note = "Simulated: the sample already contains captions and visuals.";

  if (!job.isDemo) {
    const storage = getStorage();
    const { content } = await getProcedureWithContent(job.procedureSlug);
    videoPath = jobKey(job.id, "final.mp4");
    const assembled = await withTempDir(async (dir) => {
      const doctorVideoPath = path.join(dir, "doctor.mp4");
      const narrationPath = path.join(dir, "narration.mp3");
      const outputPath = path.join(dir, "final.mp4");
      await copyOut(storage, job.doctorVideoPath!, doctorVideoPath);
      await copyOut(storage, job.audioPath!, narrationPath);
      const result = await assembleVideo({
        doctorVideoPath,
        narrationPath,
        outputPath,
        duration: job.audioDurationSeconds!,
        segments: job.segments,
        language: job.language,
        alignment: job.audioAlignment,
        content,
        watermark:
          job.contentReviewStatus === "clinician_approved" ? null : "SAMPLE CONTENT · NOT CLINICALLY REVIEWED",
        musicPath: getConfig().assembly.musicPath,
        faceCrop: getConfig().assembly.faceCrop,
      });
      await storage.put(videoPath!, await readFile(/* turbopackIgnore: true */ outputPath), "video/mp4");
      return result;
    });
    note = assembled.captionsExact ? "Captions timed from the narration." : "Captions timed by estimate; please check sync.";
    note +=
      assembled.layout === "animated"
        ? " Doctor placed over the animations."
        : " Doctor background was not green, so illustration cards were used.";
  }

  let stages = setStage(job.stages, "assembly", "done", note);
  stages = setStage(stages, "finalise", "active", null);
  return save({ videoPath, stages, status: "finalising" });
}

async function finaliseStep(job: VideoJob, save: Save): Promise<StepResult> {
  if (demoStillRunning(job, "finalise")) return "wait";
  const storage = getStorage();
  let videoPath = job.videoPath;
  if (job.isDemo) {
    videoPath = jobKey(job.id, "final.mp4");
    await storage.put(videoPath, await storage.get(job.doctorVideoPath!), "video/mp4");
  }
  if (!videoPath || !(await storage.size(videoPath))) {
    throw new AppError("The finished video file is missing or empty.", 500);
  }
  const note = job.isDemo ? "Demo sample ready." : "Video saved. Watch it in full before sharing.";
  return save({ videoPath, stages: setStage(job.stages, "finalise", "done", note), status: "completed" });
}

const STEPS: Partial<Record<JobStatus, (job: VideoJob, save: Save) => Promise<StepResult>>> = {
  queued: (job, save) =>
    save({ status: "generating_audio", stages: setStage(job.stages, "narration", "active", null) }),
  generating_audio: narrationStep,
  generating_video: videoStep,
  assembling: assemblyStep,
  finalising: finaliseStep,
};

/** Moves a job forward as far as possible. Safe to call at any time, repeatedly. */
export async function advanceJob(id: string): Promise<void> {
  const repository = getRepository();
  const token = randomUUID();
  let job = await repository.acquireLock(id, token, LEASE_MS);
  if (!job) return; // Another worker has it.

  const heartbeat = setInterval(() => {
    repository
      .updateJob(id, { lockExpiresAt: new Date(Date.now() + LEASE_MS).toISOString() }, { lockToken: token })
      .catch((error) => console.error("Lease renewal failed:", error));
  }, HEARTBEAT_MS);

  // Fenced writes: a worker that lost its lease can no longer change the job.
  const save: Save = async (patch) => {
    const updated = await repository.updateJob(id, patch, { lockToken: token });
    if (!updated) throw new LeaseLostError();
    job = updated;
    return updated;
  };

  try {
    while (ACTIVE_STATUSES.includes(job.status)) {
      const step: (j: VideoJob, s: Save) => Promise<StepResult> = STEPS[job.status]!;
      try {
        if ((await step(job, save)) === "wait") break;
      } catch (error) {
        if (error instanceof LeaseLostError) throw error;
        console.error(`Job ${id} failed during ${job.status}:`, error);
        const stage = STAGE_FOR_STATUS[job.status]!;
        const message =
          error instanceof AppError ? error.message : "An unexpected error occurred. See the server log.";
        await save({
          status: "failed",
          errorStage: stage,
          errorMessage: message.slice(0, 600),
          stages: setStage(job.stages, stage, "failed", message.slice(0, 600)),
        });
      }
    }
  } catch (error) {
    if (!(error instanceof LeaseLostError)) console.error(`Pipeline error for job ${id}:`, error);
  } finally {
    clearInterval(heartbeat);
    await repository.updateJob(id, { lockToken: null, lockExpiresAt: null }, { lockToken: token });
  }
}

export async function resumeActiveJobs(): Promise<void> {
  const ids = await getRepository().listActiveJobIds(20);
  for (const id of ids) void advanceJob(id).catch((error) => console.error(`Resume failed for ${id}:`, error));
}
