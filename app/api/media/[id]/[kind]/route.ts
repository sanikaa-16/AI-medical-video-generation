import { AppError } from "@/lib/errors";
import { handle, jobIdFrom } from "@/lib/http";
import { requireJob } from "@/lib/jobs";
import { mediaResponse } from "@/lib/media-response";

export const dynamic = "force-dynamic";

/** Staff-only media (behind the clinic password when one is set). */
export function GET(request: Request, context: { params: Promise<{ id: string; kind: string }> }) {
  return handle(async () => {
    const job = await requireJob(await jobIdFrom(context.params));
    const { kind } = await context.params;
    const download = new URL(request.url).searchParams.get("download") === "1";
    if (kind === "video" && job.status === "completed" && job.videoPath) {
      return mediaResponse(request, job.videoPath, {
        contentType: "video/mp4",
        downloadName: download ? "patient-education-video.mp4" : undefined,
      });
    }
    if (kind === "audio" && job.audioPath) {
      return mediaResponse(request, job.audioPath, { contentType: "audio/mpeg" });
    }
    throw new AppError("That media is not available.", 404);
  });
}
