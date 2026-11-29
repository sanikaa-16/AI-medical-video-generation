import type { Procedure } from "@/types/procedure";
import type { JobStatus, VideoJob } from "@/types/video-job";

/** Optimistic-concurrency conditions: the update applies only if all match. */
export interface UpdateConditions {
  status?: JobStatus[];
  lockToken?: string;
  scriptRevision?: number;
}

export interface JobStats {
  total: number;
  completed: number;
  completedDemo: number;
  inProgress: number;
  awaitingReview: number;
  failed: number;
}

export type JobPatch = Partial<Omit<VideoJob, "id" | "createdAt" | "updatedAt" | "idempotencyKey">>;

export interface Repository {
  readonly kind: "supabase" | "local";
  getProcedureBySlug(slug: string): Promise<Procedure | null>;
  /** Idempotent: returns the existing row if the idempotency key was already used. */
  createJob(job: VideoJob): Promise<{ job: VideoJob; created: boolean }>;
  getJob(id: string): Promise<VideoJob | null>;
  getJobByIdempotencyKey(key: string): Promise<VideoJob | null>;
  getJobByShareToken(token: string): Promise<VideoJob | null>;
  listJobs(limit: number): Promise<VideoJob[]>;
  listActiveJobIds(limit: number): Promise<string[]>;
  getStats(): Promise<JobStats>;
  updateJob(id: string, patch: JobPatch, where?: UpdateConditions): Promise<VideoJob | null>;
  /** Atomically takes the processing lease if free or expired. */
  acquireLock(id: string, token: string, ttlMs: number): Promise<VideoJob | null>;
}
