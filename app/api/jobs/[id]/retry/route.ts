import { after } from "next/server";
import { z } from "zod";
import { handle, jobIdFrom, json, readBody } from "@/lib/http";
import { retryJob, returnToReview, toPublicJob } from "@/lib/jobs";
import { advanceJob } from "@/lib/pipeline";

export const maxDuration = 300;

const schema = z.object({ action: z.enum(["retry", "review"]) });

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = await jobIdFrom(context.params);
    const { action } = await readBody(request, schema);
    if (action === "review") return json({ job: toPublicJob(await returnToReview(id)) });
    const job = await retryJob(id);
    after(() => advanceJob(id));
    return json({ job: toPublicJob(job) }, 202);
  });
}
