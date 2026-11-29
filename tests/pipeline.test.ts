import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approveJob, createScriptJob, createShareLink, findSharedJob, retryJob, returnToReview, revokeShareLink, toPublicJob, updateScript } from "@/lib/jobs";
import { runFfmpeg } from "@/lib/ffmpeg";
import { advanceJob, SUBMISSION_UNKNOWN } from "@/lib/pipeline";
import { getRepository } from "@/lib/db";
import type { PatientRequest } from "@/types/patient";
import { isolatedEnv } from "./helpers";

const patient: PatientRequest = { patientName: "Sanika", procedureSlug: "knee-replacement", language: "en", length: "standard" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const create = (input = patient) => createScriptJob(input, crypto.randomUUID());
const load = async (id: string) => (await getRepository().getJob(id))!;

/** Advances until the job stops being active (demo stages take 0 ms in tests). */
async function run(id: string) {
  for (let i = 0; i < 20; i++) {
    await advanceJob(id);
    const job = await load(id);
    if (job.status === "completed" || job.status === "failed") return job;
  }
  return load(id);
}

describe("demo workflow", () => {
  it("goes from script to a shareable video", async () => {
    isolatedEnv();
    const draft = await create();
    expect(draft.status).toBe("script_ready");
    await advanceJob(draft.id); // Unapproved scripts are never processed.
    expect((await load(draft.id)).status).toBe("script_ready");

    await approveJob(draft.id, 1);
    const done = await run(draft.id);
    expect(done.status).toBe("completed");
    expect(done.stages.every((s) => s.state === "done")).toBe(true);
    expect(done.stages.find((s) => s.key === "narration")!.note).toMatch(/Simulated/);
    expect(done.videoPath).toBe(`jobs/${draft.id}/final.mp4`);

    expect(done.shareToken).toBeNull(); // Never shared automatically.
    const shared = await createShareLink(draft.id);
    expect(await findSharedJob(shared.shareToken!)).toMatchObject({ id: draft.id });
    expect(JSON.stringify(toPublicJob(shared))).not.toContain(shared.shareToken!);
    await revokeShareLink(draft.id);
    expect(await findSharedJob(shared.shareToken!)).toBeNull();
  });

  it("creates one job for repeated and concurrent submissions", async () => {
    isolatedEnv();
    const key = crypto.randomUUID();
    const [a, b] = await Promise.all([createScriptJob(patient, key), createScriptJob(patient, key)]);
    const c = await createScriptJob(patient, key);
    expect(new Set([a.id, b.id, c.id]).size).toBe(1);
    await expect(createScriptJob({ ...patient, patientName: "Other" }, key)).rejects.toThrow(/already used/);
    expect(await getRepository().listJobs(10)).toHaveLength(1);
  });

  it("requires approval of the current revision", async () => {
    isolatedEnv();
    const draft = await create();
    const segments = draft.segments.map((s, i) => (i === 1 ? { ...s, text: "Edited text." } : s));
    await updateScript(draft.id, 1, segments);
    await expect(approveJob(draft.id, 1)).rejects.toThrow(/changed/);
    expect((await approveJob(draft.id, 2)).status).toBe("queued");
    expect((await approveJob(draft.id, 2)).status).toBe("queued"); // double click
    await expect(updateScript(draft.id, 2, segments)).rejects.toThrow(/already approved/);
  });

  it("runs the demo for gallbladder removal with its own sample", async () => {
    isolatedEnv();
    const draft = await create({ ...patient, procedureSlug: "gallbladder-removal", length: "short" });
    expect(draft.script).toMatch(/^Hi Sanika! Preparing for gallbladder removal/);
    expect(draft.script).not.toMatch(/knee/i);
    await approveJob(draft.id, 1);
    expect((await run(draft.id)).status).toBe("completed");
  });

  it("refuses procedures that are coming soon", async () => {
    isolatedEnv();
    await expect(create({ ...patient, procedureSlug: "angioplasty" })).rejects.toThrow(/coming soon/);
  });

  it.each(["narration", "video", "assembly"] as const)("records a %s failure and recovers", async (stage) => {
    isolatedEnv();
    const draft = await create();
    await approveJob(draft.id, 1, stage);
    const failed = await run(draft.id);
    expect(failed).toMatchObject({ status: "failed", errorStage: stage });
    expect(failed.errorMessage).toMatch(/Simulated/);
    expect(failed.lockToken).toBeNull();
    await retryJob(draft.id);
    expect((await run(draft.id)).status).toBe("completed");
  });

  it("can return a failed job to review", async () => {
    isolatedEnv();
    const draft = await create();
    await approveJob(draft.id, 1, "video");
    await run(draft.id);
    const review = await returnToReview(draft.id);
    expect(review).toMatchObject({ status: "script_ready", approvedAt: null, audioPath: null, scriptRevision: 2 });
  });
});

describe("real mode (external APIs mocked)", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  function realEnv(videoProvider: "elevenlabs" | "pruna" = "elevenlabs") {
    const dir = isolatedEnv({
      VIDEO_PROVIDER: videoProvider,
      ...(videoProvider === "pruna" ? { VIDEO_PROVIDER_API_KEY: "pruna-key" } : {}),
      DEMO_MODE: "false",
      ELEVENLABS_API_KEY: "test-key",
      ELEVENLABS_VOICE_ID: "voice123",
      ALLOW_UNREVIEWED_SAMPLE_CONTENT: "true",
      CLINIC_ACCESS_PASSWORD: "test-password",
    });
    const image = path.join(dir, "doctor.png");
    writeFileSync(image, Buffer.from("not-a-real-image"));
    vi.stubEnv("DOCTOR_REFERENCE_IMAGE_PATH", image);
  }

  async function demoAudio() {
    const { readFileSync } = await import("node:fs");
    return readFileSync("assets/demo/knee-replacement-en-short.mp3").toString("base64");
  }

  it("blocks unreviewed content unless explicitly allowed", async () => {
    realEnv();
    vi.stubEnv("ALLOW_UNREVIEWED_SAMPLE_CONTENT", "false");
    const draft = await create();
    expect(draft.isDemo).toBe(false);
    await expect(approveJob(draft.id, 1)).rejects.toThrow(/not been approved/);
  });

  /** A short green-screen clip, standing in for the provider's talking doctor. */
  async function greenDoctorVideo() {
    const { mkdtempSync, readFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const file = path.join(mkdtempSync(path.join(tmpdir(), "doc-")), "doctor.mp4");
    await runFfmpeg([
      "-y", "-loop", "1", "-framerate", "25", "-i", "assets/doctor/demo-closed.png", "-t", "2",
      "-vf", "scale=720:1280,format=yuv420p", "-c:v", "libx264", file,
    ]);
    return readFileSync(file);
  }

  it("runs the Pruna workflow and puts the doctor over the animations", async () => {
    realEnv("pruna");
    const audio = await demoAudio();
    const video = await greenDoctorVideo();
    const calls: { url: string; headers: Headers; body: unknown }[] = [];
    let uploads = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ url, headers: new Headers(init.headers), body: init.body });
      if (url.includes("/with-timestamps")) return json({ audio_base64: audio });
      if (url.endsWith("/v1/files")) return json({ id: "f", urls: { get: `https://api.pruna.ai/v1/files/f${++uploads}` } });
      if (url.endsWith("/v1/predictions")) return json({ id: "pred1" });
      if (url.endsWith("/v1/predictions/status/pred1")) {
        return json({ status: "succeeded", generation_url: "https://api.pruna.ai/v1/predictions/delivery/x/v.mp4" });
      }
      return new Response(new Uint8Array(video));
    });

    const draft = await create({ ...patient, length: "short" });
    await approveJob(draft.id, 1);
    await advanceJob(draft.id);
    expect(await load(draft.id)).toMatchObject({ providerJobId: "pred1", videoProvider: "pruna" });
    await getRepository().updateJob(draft.id, { nextPollAt: new Date(0).toISOString() });
    const job = await run(draft.id);
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("completed");
    expect(job.stages.find((s) => s.key === "assembly")!.note).toMatch(/over the animations/);

    const prediction = calls.find((c) => c.url.endsWith("/v1/predictions"))!;
    expect(prediction.headers.get("apikey")).toBe("pruna-key");
    expect(prediction.headers.get("model")).toBe("p-video-avatar");
    expect(JSON.parse(prediction.body as string).input).toMatchObject({
      image: "https://api.pruna.ai/v1/files/f1",
      audio: "https://api.pruna.ai/v1/files/f2",
      resolution: "720p",
      disable_safety_filter: false,
      disable_prompt_upsampling: true,
    });
    expect(calls.at(-1)!.headers.get("apikey")).toBe("pruna-key"); // download

    // Top corner is the plain animation background, not the green screen.
    const final = path.join(process.env.DATA_DIR!, "media", job.videoPath!);
    const { stdout } = await runFfmpeg(["-ss", "5", "-i", final, "-frames:v", "1", "-vf", "crop=20:20:20:1000", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    expect([stdout[0], stdout[1], stdout[2]].every((v) => v > 200)).toBe(true);
  }, 240_000);

  it("never resubmits to Pruna after an unclear failure, and may retry after a billing refusal", async () => {
    for (const [status, ambiguous] of [[500, true], [402, false]] as const) {
      realEnv("pruna");
      const audio = await demoAudio();
      let predictions = 0;
      vi.stubGlobal("fetch", async (url: string) => {
        if (url.includes("/with-timestamps")) return json({ audio_base64: audio });
        if (url.endsWith("/v1/files")) return json({ urls: { get: "https://api.pruna.ai/v1/files/f" } });
        predictions++;
        return json({ message: "nope" }, status);
      });
      const draft = await create({ ...patient, length: "short" });
      await approveJob(draft.id, 1);
      const failed = await run(draft.id);
      expect(failed.errorStage).toBe("video");
      expect(failed.providerSubmitStartedAt === null).toBe(!ambiguous);
      expect(predictions).toBe(1);
    }
  });

  it("blocks a bad video model before any paid call", async () => {
    realEnv();
    vi.stubEnv("VIDEO_PROVIDER_MODEL_ID", "veo-3.1-generate-001");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const draft = await create();
    await expect(approveJob(draft.id, 1)).rejects.toThrow(/VIDEO_PROVIDER_MODEL_ID/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not submit narration longer than the model limit", async () => {
    realEnv();
    vi.stubEnv("VIDEO_MAX_AUDIO_SECONDS", "10");
    const audio = await demoAudio();
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return json({ audio_base64: audio });
    });
    const draft = await create();
    await approveJob(draft.id, 1);
    expect((await run(draft.id)).errorMessage).toMatch(/at most 10/);
    expect(urls).toHaveLength(1);
  });

  it("sends the documented requests and renders the final video", async () => {
    realEnv();
    const audio = await demoAudio();
    const { readFileSync } = await import("node:fs");
    const calls: { url: string; body?: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body as string) : undefined });
      if (url.includes("/with-timestamps")) return json({ audio_base64: audio, alignment: null });
      if (url.endsWith("/v1/flows/video")) return json({ id: "gen_1", status: "pending" });
      if (url.endsWith("/v1/flows/video/gen_1")) {
        return json({ id: "gen_1", status: "completed", content_url: "https://files.test/v.mp4", content_mime_type: "video/mp4" });
      }
      return new Response(new Uint8Array(readFileSync("assets/demo/knee-replacement-kn-short.mp4")));
    });

    const draft = await create({ ...patient, length: "short" });
    await approveJob(draft.id, 1);
    await advanceJob(draft.id);
    let job = await load(draft.id);
    expect(job).toMatchObject({ status: "generating_video", providerJobId: "gen_1" });

    // Not polled again before the documented minimum interval has passed.
    await advanceJob(draft.id);
    expect(calls).toHaveLength(2);
    await getRepository().updateJob(draft.id, { nextPollAt: new Date(0).toISOString() });
    job = await run(draft.id);
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("completed");

    expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/text-to-speech/voice123/with-timestamps?output_format=mp3_44100_128");
    expect(calls[0].body).toMatchObject({ model_id: "eleven_multilingual_v2", text: draft.script });
    expect(Object.keys(calls[1].body!).sort()).toEqual(["audio", "image", "model_id", "resolution"]);
    expect(calls[1].body).toMatchObject({
      model_id: "creatify-aurora-2",
      audio: { type: "inline_base64", mime_type: "audio/mpeg" },
      image: { type: "inline_base64", mime_type: "image/png" },
    });
  }, 240_000);

  it("never resubmits when the outcome of a submission is unknown", async () => {
    realEnv();
    const audio = await demoAudio();
    let submissions = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/with-timestamps")) return json({ audio_base64: audio });
      submissions++;
      return json({ detail: { code: "internal_error", message: "boom" } }, 500);
    });
    const draft = await create({ ...patient, length: "short" });
    await approveJob(draft.id, 1);
    const failed = await run(draft.id);
    expect(failed.errorMessage).toBe(SUBMISSION_UNKNOWN);
    expect(failed.providerSubmitStartedAt).not.toBeNull();
    expect(submissions).toBe(1);
  });

  it("stores a clear error for a plan restriction", async () => {
    realEnv();
    const audio = await demoAudio();
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("/with-timestamps")
        ? json({ audio_base64: audio })
        : json({ detail: { code: "paid_plan_required", message: "Upgrade" } }, 402),
    );
    const draft = await create({ ...patient, length: "short" });
    await approveJob(draft.id, 1);
    const failed = await run(draft.id);
    expect(failed).toMatchObject({ errorStage: "video", providerSubmitStartedAt: null });
    expect(failed.errorMessage).toMatch(/paid_plan_required.*Pro plan/);
  });

  it("spends nothing if the server is switched back to demo mode", async () => {
    realEnv();
    const draft = await create();
    await approveJob(draft.id, 1);
    vi.stubEnv("DEMO_MODE", "true");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect((await run(draft.id)).errorMessage).toMatch(/DEMO_MODE is on/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
