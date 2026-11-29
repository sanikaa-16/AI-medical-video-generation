import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVE_STATUSES, type JobStatus, type VideoJob } from "@/types/video-job";
import type { Procedure } from "@/types/procedure";
import type { JobPatch, JobStats, Repository, UpdateConditions } from "./repository";

/** Domain field -> database column. audio_url / video_url hold private storage keys. */
export const JOB_COLUMNS: Record<keyof VideoJob, string> = {
  id: "id",
  patientName: "patient_name",
  procedureId: "procedure_id",
  procedureSlug: "procedure_slug",
  language: "language",
  length: "script_length",
  script: "script",
  segments: "script_segments",
  scriptSource: "script_source",
  scriptNote: "script_note",
  scriptRevision: "script_revision",
  contentVersion: "content_version",
  contentReviewStatus: "content_review_status",
  status: "status",
  stages: "stages",
  errorMessage: "error_message",
  errorStage: "error_stage",
  isDemo: "is_demo",
  idempotencyKey: "idempotency_key",
  approvedAt: "approved_at",
  audioPath: "audio_url",
  audioAlignment: "audio_alignment",
  audioDurationSeconds: "audio_duration_seconds",
  videoProvider: "video_provider",
  providerJobId: "provider_job_id",
  providerSubmitStartedAt: "provider_submit_started_at",
  providerPollCount: "provider_poll_count",
  nextPollAt: "next_poll_at",
  doctorVideoPath: "doctor_video_url",
  videoPath: "video_url",
  shareToken: "share_token",
  shareExpiresAt: "share_expires_at",
  lockToken: "lock_token",
  lockExpiresAt: "lock_expires_at",
  simulateFailureStage: "simulate_failure_stage",
  createdAt: "created_at",
  updatedAt: "updated_at",
};

const TIMESTAMP_FIELDS = new Set<keyof VideoJob>([
  "approvedAt",
  "providerSubmitStartedAt",
  "nextPollAt",
  "shareExpiresAt",
  "lockExpiresAt",
  "createdAt",
  "updatedAt",
]);

export function toRow(patch: Partial<VideoJob>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(patch)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [JOB_COLUMNS[key as keyof VideoJob], value]),
  );
}

export function fromRow(row: Record<string, unknown>): VideoJob {
  const entries = (Object.keys(JOB_COLUMNS) as (keyof VideoJob)[]).map((key) => {
    let value = row[JOB_COLUMNS[key]] ?? null;
    if (TIMESTAMP_FIELDS.has(key) && typeof value === "string") value = new Date(value).toISOString();
    if (key === "audioDurationSeconds" && value !== null) value = Number(value);
    return [key, value];
  });
  return Object.fromEntries(entries) as unknown as VideoJob;
}

type Result = { data: unknown; error: { message: string; code?: string } | null };

function check<T extends Result>(result: T, action: string): T {
  if (result.error) throw new Error(`Supabase ${action} failed: ${result.error.message}`);
  return result;
}

export class SupabaseRepository implements Repository {
  readonly kind = "supabase" as const;

  constructor(private readonly client: SupabaseClient) {}

  private jobs() {
    return this.client.from("video_jobs");
  }

  async getProcedureBySlug(slug: string): Promise<Procedure | null> {
    const { data } = check(
      await this.client
        .from("procedures")
        .select("id,name,slug,description,approved_content")
        .eq("slug", slug)
        .maybeSingle(),
      "procedure lookup",
    );
    if (!data) return null;
    const row = data as { id: string; name: string; slug: string; description: string; approved_content: unknown };
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      available: row.approved_content !== null,
      content: (row.approved_content as Procedure["content"]) ?? null,
    };
  }

  async createJob(job: VideoJob) {
    const result = await this.jobs().insert(toRow(job)).select().single();
    if (result.error?.code === "23505") {
      const existing = await this.getJobByIdempotencyKey(job.idempotencyKey);
      if (existing) return { job: existing, created: false };
    }
    check(result, "job insert");
    return { job: fromRow(result.data as Record<string, unknown>), created: true };
  }

  private async findBy(column: string, value: string): Promise<VideoJob | null> {
    const { data } = check(await this.jobs().select("*").eq(column, value).maybeSingle(), "job lookup");
    return data ? fromRow(data as Record<string, unknown>) : null;
  }

  getJob(id: string) {
    return this.findBy("id", id);
  }

  getJobByIdempotencyKey(key: string) {
    return this.findBy("idempotency_key", key);
  }

  getJobByShareToken(token: string) {
    return this.findBy("share_token", token);
  }

  async listJobs(limit: number) {
    const { data } = check(
      await this.jobs().select("*").order("created_at", { ascending: false }).limit(limit),
      "job list",
    );
    return (data as Record<string, unknown>[]).map(fromRow);
  }

  async listActiveJobIds(limit: number) {
    const { data } = check(
      await this.jobs().select("id").in("status", [...ACTIVE_STATUSES]).limit(limit),
      "active job list",
    );
    return (data as { id: string }[]).map((r) => r.id);
  }

  async getStats(): Promise<JobStats> {
    const count = async (statuses?: readonly JobStatus[], demoOnly = false) => {
      let query = this.jobs().select("id", { count: "exact", head: true });
      if (statuses) query = query.in("status", [...statuses]);
      if (demoOnly) query = query.eq("is_demo", true);
      const result = await query;
      check(result, "job count");
      return result.count ?? 0;
    };
    const [total, completed, completedDemo, inProgress, awaitingReview, failed] = await Promise.all([
      count(),
      count(["completed"]),
      count(["completed"], true),
      count(ACTIVE_STATUSES),
      count(["script_ready"]),
      count(["failed"]),
    ]);
    return { total, completed, completedDemo, inProgress, awaitingReview, failed };
  }

  async updateJob(id: string, patch: JobPatch, where: UpdateConditions = {}) {
    let query = this.jobs().update(toRow(patch)).eq("id", id);
    if (where.status) query = query.in("status", where.status);
    if (where.lockToken !== undefined) query = query.eq("lock_token", where.lockToken);
    if (where.scriptRevision !== undefined) query = query.eq("script_revision", where.scriptRevision);
    const { data } = check(await query.select().maybeSingle(), "job update");
    return data ? fromRow(data as Record<string, unknown>) : null;
  }

  async acquireLock(id: string, token: string, ttlMs: number) {
    const now = Date.now();
    // A single conditional UPDATE, so two servers cannot both win the lease.
    const { data } = check(
      await this.jobs()
        .update({ lock_token: token, lock_expires_at: new Date(now + ttlMs).toISOString() })
        .eq("id", id)
        .or(`lock_expires_at.is.null,lock_expires_at.lt."${new Date(now).toISOString()}"`)
        .select()
        .maybeSingle(),
      "lock",
    );
    return data ? fromRow(data as Record<string, unknown>) : null;
  }
}
