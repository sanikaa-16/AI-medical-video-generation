import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ScriptReview } from "@/components/ScriptReview";
import { getRepository } from "@/lib/db";
import { toPublicJob } from "@/lib/jobs";
import { getProcedureWithContent } from "@/lib/procedure-content";
import { jobIdSchema } from "@/lib/validation";

export const metadata: Metadata = { title: "Review script" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = jobIdSchema.safeParse(id).success ? await getRepository().getJob(id) : null;
  if (!job) notFound();
  if (job.status !== "script_ready") redirect(`/results/${job.id}`);
  const { content } = await getProcedureWithContent(job.procedureSlug);
  return (
    <div className="narrow">
      <h1>Review the script</h1>
      <p className="muted">Nothing is generated or shared until you approve.</p>
      <ScriptReview
        // A new revision after a server-side change remounts with fresh state.
        key={job.scriptRevision}
        initialJob={toPublicJob(job)}
        sectionTitles={Object.fromEntries(content.sections.map((s) => [s.id, s.title.en]))}
        contentNotice={content.review.status === "clinician_approved" ? null : content.review.notice}
      />
    </div>
  );
}
