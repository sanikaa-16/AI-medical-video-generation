import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import gallbladderRemoval from "@/knowledge/gallbladder-removal.json";
import kneeReplacement from "@/knowledge/knee-replacement.json";
import { ACTIVE_STATUSES, type VideoJob } from "@/types/video-job";
import type { Procedure, ProcedureContent } from "@/types/procedure";
import { PROCEDURE_CATALOGUE } from "../catalogue";
import type { JobPatch, JobStats, Repository, UpdateConditions } from "./repository";

const LOCAL_CONTENT: Record<string, ProcedureContent> = {
  "knee-replacement": kneeReplacement as ProcedureContent,
  "gallbladder-removal": gallbladderRemoval as ProcedureContent,
};

interface Database {
  jobs: VideoJob[];
}

// Shared across module instances (Next may bundle routes and pages separately).
const globalQueue = globalThis as unknown as { __localDbQueue?: Promise<unknown> };

function serialise<T>(task: () => Promise<T>): Promise<T> {
  const run = (globalQueue.__localDbQueue ?? Promise.resolve()).then(task, task);
  globalQueue.__localDbQueue = run.catch(() => undefined);
  return run;
}

/**
 * JSON-file repository so the app runs with no external services. Safe for one
 * server process only; use Supabase for anything beyond local demonstration.
 */
export class LocalRepository implements Repository {
  readonly kind = "local" as const;
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "db.json");
  }

  private async read(): Promise<Database> {
    try {
      return JSON.parse(await readFile(/* turbopackIgnore: true */ this.file, "utf8")) as Database;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { jobs: [] };
      throw error; // Never silently overwrite a corrupt database.
    }
  }

  private async write(db: Database): Promise<void> {
    await mkdir(/* turbopackIgnore: true */ path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(db, null, 2), { mode: 0o600 });
    await rename(temp, this.file);
  }

  async getProcedureBySlug(slug: string): Promise<Procedure | null> {
    const entry = PROCEDURE_CATALOGUE.find((p) => p.slug === slug);
    return entry ? { ...entry, content: LOCAL_CONTENT[slug] ?? null } : null;
  }

  createJob(job: VideoJob) {
    return serialise(async () => {
      const db = await this.read();
      const existing = db.jobs.find((j) => j.idempotencyKey === job.idempotencyKey);
      if (existing) return { job: existing, created: false };
      db.jobs.push(job);
      await this.write(db);
      return { job, created: true };
    });
  }

  private find(predicate: (job: VideoJob) => boolean) {
    return serialise(async () => (await this.read()).jobs.find(predicate) ?? null);
  }

  getJob(id: string) {
    return this.find((j) => j.id === id);
  }

  getJobByIdempotencyKey(key: string) {
    return this.find((j) => j.idempotencyKey === key);
  }

  getJobByShareToken(token: string) {
    return this.find((j) => j.shareToken === token);
  }

  listJobs(limit: number) {
    return serialise(async () =>
      (await this.read()).jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit),
    );
  }

  listActiveJobIds(limit: number) {
    return serialise(async () =>
      (await this.read()).jobs
        .filter((j) => ACTIVE_STATUSES.includes(j.status))
        .slice(0, limit)
        .map((j) => j.id),
    );
  }

  getStats(): Promise<JobStats> {
    return serialise(async () => {
      const { jobs } = await this.read();
      const completed = jobs.filter((j) => j.status === "completed");
      return {
        total: jobs.length,
        completed: completed.length,
        completedDemo: completed.filter((j) => j.isDemo).length,
        inProgress: jobs.filter((j) => ACTIVE_STATUSES.includes(j.status)).length,
        awaitingReview: jobs.filter((j) => j.status === "script_ready").length,
        failed: jobs.filter((j) => j.status === "failed").length,
      };
    });
  }

  updateJob(id: string, patch: JobPatch, where: UpdateConditions = {}) {
    return serialise(async () => {
      const db = await this.read();
      const job = db.jobs.find((j) => j.id === id);
      if (!job) return null;
      if (where.status && !where.status.includes(job.status)) return null;
      if (where.lockToken !== undefined && job.lockToken !== where.lockToken) return null;
      if (where.scriptRevision !== undefined && job.scriptRevision !== where.scriptRevision) return null;
      Object.assign(job, patch, { updatedAt: new Date().toISOString() });
      await this.write(db);
      return job;
    });
  }

  acquireLock(id: string, token: string, ttlMs: number) {
    return serialise(async () => {
      const db = await this.read();
      const job = db.jobs.find((j) => j.id === id);
      const now = Date.now();
      if (!job || (job.lockExpiresAt && Date.parse(job.lockExpiresAt) > now)) return null;
      job.lockToken = token;
      job.lockExpiresAt = new Date(now + ttlMs).toISOString();
      await this.write(db);
      return job;
    });
  }
}
