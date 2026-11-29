import { handle, json, readBody } from "@/lib/http";
import { createScriptJob, toPublicJob } from "@/lib/jobs";
import { createScriptSchema } from "@/lib/validation";

export const maxDuration = 300;

/** Retrieves approved content and drafts a personalised script for review. */
export function POST(request: Request) {
  return handle(async () => {
    const { idempotencyKey, ...input } = await readBody(request, createScriptSchema);
    const job = await createScriptJob(input as Parameters<typeof createScriptJob>[0], idempotencyKey);
    return json({ job: toPublicJob(job) }, 201);
  });
}
