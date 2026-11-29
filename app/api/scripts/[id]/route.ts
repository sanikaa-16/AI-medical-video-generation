import { handle, jobIdFrom, json, readBody } from "@/lib/http";
import { toPublicJob, updateScript } from "@/lib/jobs";
import { updateScriptSchema } from "@/lib/validation";

/** Saves staff edits to a draft script. */
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = await jobIdFrom(context.params);
    const { revision, segments } = await readBody(request, updateScriptSchema);
    return json({ job: toPublicJob(await updateScript(id, revision, segments)) });
  });
}
