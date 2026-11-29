import "server-only";
import { spawn } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";
import { AppError } from "./errors";

export function ffmpegPath(): string {
  const binary = process.env.FFMPEG_PATH || ffmpegStatic;
  if (!binary) throw new AppError("FFmpeg is not available. Set FFMPEG_PATH.", 500);
  return binary;
}

export function runFfmpeg(
  args: string[],
  options: { cwd?: string; timeoutMs?: number; allowFailure?: boolean } = {},
): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    // Arguments are passed as an array: no shell, so no injection.
    const child = spawn(/* turbopackIgnore: true */ ffmpegPath(), ["-hide_banner", "-nostdin", ...args], {
      cwd: options.cwd,
      timeout: options.timeoutMs ?? 10 * 60_000,
    });
    const stdout: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => stdout.push(d));
    child.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-20_000);
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0 || options.allowFailure) return resolve({ stdout: Buffer.concat(stdout), stderr });
      console.error(stderr.slice(-4000));
      reject(new AppError(`FFmpeg failed (${signal ?? `exit code ${code}`}). See the server log.`, 500));
    });
  });
}

export function parseDuration(ffmpegOutput: string): number | null {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(ffmpegOutput);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

export async function probeDuration(file: string): Promise<number> {
  // "ffmpeg -i" with no output exits non-zero but prints the duration.
  const { stderr } = await runFfmpeg(["-i", file], { allowFailure: true });
  const duration = parseDuration(stderr);
  if (!duration) throw new AppError("Could not read the media duration.", 500);
  return duration;
}
