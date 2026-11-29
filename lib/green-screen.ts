import "server-only";
import { runFfmpeg } from "./ffmpeg";

export interface GreenScreen {
  /** Measured background colour, as 0xRRGGBB. */
  colour: string;
  /** How far down (in 1920-pixel frame units) to place the doctor. */
  offsetY: number;
}

const W = 108;
const H = 192;
/** Where the top of the head should sit, below the animation area. */
const HEAD_TOP = 870;
const MAX_OFFSET = 640;

const isGreen = (r: number, g: number, b: number) => g > 80 && g > r * 1.35 && g > b * 1.2;

/** Reads an RGB thumbnail: is the background green, and where does the head start? */
export function analyseFrame(rgb: Buffer): GreenScreen | null {
  const pixel = (x: number, y: number) => [...rgb.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)] as [number, number, number];
  // Upper corners and sides: clear of the person in a head-and-shoulders portrait.
  const samples = [[2, 2], [W - 3, 2], [2, 40], [W - 3, 40], [W >> 1, 2]].map(([x, y]) => pixel(x, y));
  if (rgb.length < W * H * 3 || !samples.every((p) => isGreen(...p))) return null;
  const median = (channel: number) => samples.map((p) => p[channel]).sort((a, b) => a - b)[2];
  const colour = `0x${[0, 1, 2].map((c) => median(c).toString(16).padStart(2, "0")).join("")}`;

  let top = 0;
  for (; top < H; top++) {
    let person = 0;
    for (let x = 12; x < W - 12; x++) if (!isGreen(...pixel(x, top))) person++;
    if (person >= 6) break;
  }
  const headTop = (top / H) * 1920;
  return { colour, offsetY: Math.round(Math.min(MAX_OFFSET, Math.max(0, HEAD_TOP - headTop))) };
}

export async function detectGreenScreen(video: string): Promise<GreenScreen | null> {
  const { stdout } = await runFfmpeg([
    "-i", video, "-frames:v", "1",
    "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`,
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
  ]);
  return analyseFrame(stdout);
}
