/**
 * Background ticker for a long-running Node server: unfinished jobs progress even
 * if nobody has the page open, and resume after a restart. On serverless hosts,
 * status polling drives the same pipeline instead.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const state = globalThis as unknown as { __jobTicker?: ReturnType<typeof setInterval> };
  if (state.__jobTicker) return;
  const { resumeActiveJobs } = await import("./lib/pipeline");
  state.__jobTicker = setInterval(() => {
    resumeActiveJobs().catch((error) => console.error("Job ticker failed:", error));
  }, 5000);
  state.__jobTicker.unref?.();
}
