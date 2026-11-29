import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { JobView } from "@/components/JobView";
import { getRepository } from "@/lib/db";
import { toPublicJob } from "@/lib/jobs";
import { getShareDetails } from "@/lib/share";
import { jobIdSchema } from "@/lib/validation";

export const metadata: Metadata = { title: "Video" };

export default async function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = jobIdSchema.safeParse(id).success ? await getRepository().getJob(id) : null;
  if (!job) notFound();
  if (job.status === "script_ready") redirect(`/review/${job.id}`);
  return <JobView key={job.id} initialJob={toPublicJob(job)} share={await getShareDetails(job)} />;
}
