import type { Metadata } from "next";
import Link from "next/link";
import { DashboardStats } from "@/components/DashboardStats";
import { VideoHistory } from "@/components/VideoHistory";
import { getRepository } from "@/lib/db";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const repository = getRepository();
  const [stats, jobs] = await Promise.all([repository.getStats(), repository.listJobs(6)]);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Welcome back</h1>
          <p className="muted">Help patients understand their procedure with a short video in their language.</p>
        </div>
        <Link className="button" href="/generate">+ New patient video</Link>
      </div>
      <DashboardStats stats={stats} />
      <section className="card">
        <div className="page-head" style={{ marginBottom: 8 }}>
          <h2>Recent activity</h2>
          <Link href="/history">View all</Link>
        </div>
        <VideoHistory jobs={jobs} />
      </section>
    </>
  );
}
