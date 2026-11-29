import type { Metadata } from "next";
import { VideoHistory } from "@/components/VideoHistory";
import { getRepository } from "@/lib/db";

export const metadata: Metadata = { title: "History" };

export default async function HistoryPage() {
  const jobs = await getRepository().listJobs(200);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Generation history</h1>
          <p className="muted">The 200 most recent video requests.</p>
        </div>
      </div>
      <section className="card">
        <VideoHistory jobs={jobs} />
      </section>
    </>
  );
}
