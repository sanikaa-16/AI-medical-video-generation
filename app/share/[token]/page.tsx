import type { Metadata } from "next";
import { VideoPlayer } from "@/components/VideoPlayer";
import { findSharedJob } from "@/lib/jobs";
import { shareTokenSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
// Generic title: no patient or procedure details in link previews.
export const metadata: Metadata = { title: "Your health video" };

/** Patient-facing page. Shows only the video; no name or record details. */
export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const job = shareTokenSchema.safeParse(token).success ? await findSharedJob(token) : null;
  if (!job) {
    return (
      <main className="share-page">
        <h1>This link is not available</h1>
        <p>It may have expired or been turned off. Please ask your hospital or clinic for a new link.</p>
      </main>
    );
  }
  const src = `/api/share/${token}/video`;
  return (
    <main className="share-page">
      <h1>Your health video</h1>
      <p>Tap play to watch.</p>
      {job.isDemo && <div className="banner demo">This is a demonstration sample, not a personal video.</div>}
      <VideoPlayer src={src} label="Health education video" />
      <p style={{ marginTop: 18 }}>
        <a className="button" href={`${src}?download=1`}>Download video</a>
      </p>
      <p className="muted small">
        This video is general information. It does not replace advice from your care team. Ask them if you have
        questions.
      </p>
    </main>
  );
}
