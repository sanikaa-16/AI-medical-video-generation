/** Applies the real SQL to an in-process Postgres (PGlite). */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { fromRow, JOB_COLUMNS, toRow } from "@/lib/db/supabase-repository";

const db = new PGlite();
const read = (file: string) => readFileSync(file, "utf8");

beforeAll(async () => {
  // Minimal stand-ins for objects Supabase provides.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean);
  `);
  await db.exec(read("supabase/migrations/20261128000001_init.sql"));
  await db.exec(read("supabase/migrations/20261128000002_storage.sql"));
  await db.exec(read("supabase/seed.sql"));
  await db.exec(read("supabase/seed.sql")); // Re-running the seed is safe.
});

const insert = (extra: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = {
    patient_name: "Test Patient",
    procedure_id: "5b0f7c2e-1d3a-4e8b-9a51-2f6c8d4b7a10",
    procedure_slug: "knee-replacement",
    language: "en",
    script_length: "short",
    script: "Hello",
    script_segments: "[]",
    script_source: "template",
    content_version: "x",
    content_review_status: "sample_unreviewed",
    stages: "[]",
    idempotency_key: crypto.randomUUID(),
    ...extra,
  };
  const keys = Object.keys(row);
  return db.query(
    `insert into video_jobs (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning *`,
    Object.values(row),
  );
};

describe("database schema", () => {
  it("seeds five procedures, two with content", async () => {
    const { rows } = await db.query<{ n: number; ready: number }>(
      "select count(*)::int n, count(approved_content)::int ready from procedures",
    );
    expect(rows[0]).toEqual({ n: 5, ready: 2 });
  });

  it("has exactly the columns the repository maps", async () => {
    const { rows } = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'video_jobs'",
    );
    expect(rows.map((r) => r.column_name).sort()).toEqual(Object.values(JOB_COLUMNS).sort());
  });

  it("round-trips a row through the repository mapping", async () => {
    const job = fromRow((await insert()).rows[0] as Record<string, unknown>);
    expect(job.status).toBe("script_ready");
    expect(job.isDemo).toBe(true);
    expect(toRow({ patientName: "A", audioPath: null })).toEqual({ patient_name: "A", audio_url: null });
  });

  it("prevents duplicate requests and unapproved generation", async () => {
    const key = crypto.randomUUID();
    await insert({ idempotency_key: key });
    await expect(insert({ idempotency_key: key })).rejects.toThrow(/unique/i);
    await expect(insert({ status: "queued" })).rejects.toThrow(/approval_required/);
    await expect(insert({ status: "completed", approved_at: new Date() })).rejects.toThrow(/completed_has_video/);
  });

  it("enables row level security and keeps the bucket private", async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where relname in ('procedures','video_jobs')",
    );
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);
    const bucket = await db.query<{ public: boolean }>("select public from storage.buckets");
    expect(bucket.rows[0].public).toBe(false);
  });
});
