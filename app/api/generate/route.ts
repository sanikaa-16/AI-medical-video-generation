import { after } from "next/server";
import { handle, json, readBody } from "@/lib/http";
import { approveJob, toPublicJob } from "@/lib/jobs";
import { advanceJob } from "@/lib/pipeline";
import { approveSchema } from "@/lib/validation";

export const maxDuration = 300;

/** Approves a reviewed script and starts audio and video generation. */
export function POST(request: Request) {
  return handle(async () => {
    const { jobId, revision, simulateFailureStage } = await readBody(request, approveSchema);
    const job = await approveJob(jobId, revision, simulateFailureStage ?? null);
    after(() => advanceJob(job.id));
    return json({ job: toPublicJob(job) }, 202);
  });
}
