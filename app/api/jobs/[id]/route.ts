import { after } from "next/server";
import { ACTIVE_STATUSES } from "@/types/video-job";
import { handle, jobIdFrom, json } from "@/lib/http";
import { requireJob, toPublicJob } from "@/lib/jobs";
import { advanceJob } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Current job status (polled by the progress screen). Also nudges the pipeline. */
export function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const job = await requireJob(await jobIdFrom(context.params));
    if (ACTIVE_STATUSES.includes(job.status)) after(() => advanceJob(job.id));
    return json({ job: toPublicJob(job) });
  });
}
