import { z } from "zod";
import { handle, jobIdFrom, json, readBody } from "@/lib/http";
import { createShareLink, revokeShareLink, toPublicJob } from "@/lib/jobs";
import { getShareDetails } from "@/lib/share";

const schema = z.object({ action: z.enum(["create", "revoke"]) });

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = await jobIdFrom(context.params);
    const { action } = await readBody(request, schema);
    const job = action === "create" ? await createShareLink(id) : await revokeShareLink(id);
    return json({ job: toPublicJob(job), share: await getShareDetails(job) });
  });
}
