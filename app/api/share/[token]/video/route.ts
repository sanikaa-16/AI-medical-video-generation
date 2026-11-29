import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { findSharedJob } from "@/lib/jobs";
import { mediaResponse } from "@/lib/media-response";
import { shareTokenSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** Public, token-protected video for the patient. */
export function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    const { token } = await context.params;
    const job = shareTokenSchema.safeParse(token).success ? await findSharedJob(token) : null;
    if (!job) throw new AppError("This link is invalid or has expired.", 404);
    const download = new URL(request.url).searchParams.get("download") === "1";
    return mediaResponse(request, job.videoPath!, {
      contentType: "video/mp4",
      downloadName: download ? "health-education-video.mp4" : undefined,
    });
  });
}
