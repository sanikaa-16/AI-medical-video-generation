import { getRepository } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { toPublicJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(async () => {
    const jobs = await getRepository().listJobs(100);
    return json({ jobs: jobs.map(toPublicJob) });
  });
}
