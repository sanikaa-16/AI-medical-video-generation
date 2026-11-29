import "server-only";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { LanguageCode } from "@/types/patient";
import type { ProcedureContent } from "@/types/procedure";
import type { Alignment, ScriptSegment } from "@/types/video-job";
import { buildAss, buildTimings, type SegmentWindow, type TimedText } from "./captions";
import { runFfmpeg } from "./ffmpeg";
import { detectGreenScreen, type GreenScreen } from "./green-screen";
import { LANGUAGES } from "./languages";

export const OUTPUT_WIDTH = 1080;
export const OUTPUT_HEIGHT = 1920;
const FPS = 30;
const FADE = 0.4;
const PIP = { size: 360, x: 668, y: 1175 };
/** Size and position of the animated background clips (assets/scenes). */
export const SCENE = { width: 1080, height: 600, y: 235, background: "#f1ecfa" };
/** Square region of the 1080x1920 doctor frame shown in the small circle. */
export interface FaceCrop {
  x: number;
  y: number;
  size: number;
}

/** Suits a head-and-shoulders portrait with the face about 40% from the top. */
export const DEFAULT_FACE_CROP: FaceCrop = { x: 210, y: 440, size: 700 };

export interface VisualCue {
  visual: string;
  title: string;
  start: number;
  end: number;
}

/**
 * The doctor opens each section full screen; the supporting visual then takes
 * over with the doctor kept alongside in a circle. Greeting and closing stay on
 * the doctor, who remains the main presenter.
 */
export function planVisuals(
  windows: SegmentWindow[],
  content: ProcedureContent,
  language: LanguageCode,
): VisualCue[] {
  const cues: VisualCue[] = [];
  for (const window of windows) {
    const section = content.sections.find((s) => s.id === window.sectionId);
    if (!section?.visual) continue;
    const length = window.end - window.start;
    const start = window.start + Math.min(length * 0.35, 1.6);
    if (window.end - start < 1.5) continue;
    cues.push({ visual: section.visual, title: section.title[language], start, end: window.end });
  }
  return cues;
}

/**
 * Animated backgrounds for the green-screen layout: one scene for every part of
 * the narration, continuous from start to end. Greeting and closing use the
 * "welcome" scene.
 */
export function planScenes(
  windows: SegmentWindow[],
  content: ProcedureContent,
  language: LanguageCode,
  duration: number,
): { scene: string; title: string | null; start: number; end: number }[] {
  const scenes: { scene: string; title: string | null; start: number; end: number }[] = [];
  for (const window of windows) {
    const section = content.sections.find((s) => s.id === window.sectionId);
    const scene = section?.visual ?? "welcome";
    if (scenes.at(-1)?.scene === scene) continue;
    scenes.push({ scene, title: section?.title[language] ?? null, start: window.start, end: duration });
  }
  if (scenes.length) scenes[0].start = 0;
  scenes.forEach((s, i) => {
    s.end = scenes[i + 1]?.start ?? duration;
  });
  return scenes;
}

/** How long a scene stays on screen, including the cross-fade into the next. */
const sceneLength = (s: { start: number; end: number }) => s.end - s.start + FADE;

/**
 * Doctor in front of the animations: scenes are drawn on a plain background, then
 * the green is keyed out of the doctor video and she is placed over the bottom.
 */
export function buildGreenScreenGraph(
  scenes: { start: number; end: number }[],
  hasMusic: boolean,
  screen: GreenScreen,
): string {
  const t = (n: number) => n.toFixed(2);
  const background = SCENE.background.replace("#", "0x");
  const filters = [`color=c=${background}:s=${OUTPUT_WIDTH}x${OUTPUT_HEIGHT}:r=${FPS}[bg]`];
  let last = "bg";
  // Inputs: 0 doctor, 1 narration, 2.. scenes, then music.
  scenes.forEach((scene, i) => {
    const length = sceneLength(scene);
    filters.push(
      `[${2 + i}:v]fps=${FPS},tpad=stop_mode=clone:stop_duration=${t(length)},trim=duration=${t(length)},` +
        `format=yuva420p,fade=t=in:st=0:d=${i ? FADE : 0.01}:alpha=1,setpts=PTS-STARTPTS+${t(scene.start)}/TB[s${i}]`,
    );
    filters.push(`[${last}][s${i}]overlay=0:${SCENE.y}:eof_action=pass[b${i}]`);
    last = `b${i}`;
  });
  filters.push(
    `[0:v]scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:force_original_aspect_ratio=increase,` +
      `crop=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=600,` +
      `chromakey=color=${screen.colour}:similarity=0.13:blend=0.06,despill=type=green,format=yuva420p[doctor]`,
    `[${last}][doctor]overlay=0:${screen.offsetY}[composed]`,
    `[composed]ass=filename=captions.ass:fontsdir=fonts,format=yuv420p[vout]`,
  );
  if (hasMusic) filters.push(...musicFilters(2 + scenes.length));
  return filters.join(";");
}

const musicFilters = (input: number) => [
  `[${input}:a]volume=0.06,aresample=44100[bed]`,
  // duration=first keeps the narration length; normalize=0 keeps speech loud.
  `[1:a]aresample=44100[voice]`,
  `[voice][bed]amix=inputs=2:duration=first:normalize=0[aout]`,
];

export function buildFilterGraph(
  cues: VisualCue[],
  hasMusic: boolean,
  face: FaceCrop = DEFAULT_FACE_CROP,
): string {
  const t = (n: number) => n.toFixed(2);
  const base =
    `[0:v]scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:force_original_aspect_ratio=increase,` +
    `crop=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=600`;
  const filters: string[] = [];
  if (cues.length) {
    filters.push(`${base},split=2[doctor][face]`);
  } else {
    filters.push(`${base}[doctor]`);
  }
  let last = "doctor";
  // Inputs: 0 doctor, 1 narration, 2 circle mask, 3 ring, 4.. visuals, then music.
  cues.forEach((cue, i) => {
    // Each card input only exists for its own window (see the input arguments),
    // so it is faded relative to zero and then shifted into place.
    const length = cue.end - cue.start;
    filters.push(
      `[${4 + i}:v]format=yuva420p,fade=t=in:st=0:d=${FADE}:alpha=1,` +
        `fade=t=out:st=${t(Math.max(0, length - FADE))}:d=${FADE}:alpha=1,setpts=PTS+${t(cue.start)}/TB[card${i}]`,
    );
    filters.push(
      `[${last}][card${i}]overlay=0:0:eof_action=pass:enable='between(t,${t(cue.start)},${t(cue.end)})'[v${i}]`,
    );
    last = `v${i}`;
  });
  if (cues.length) {
    const visible = cues.map((c) => `between(t,${t(c.start + FADE / 2)},${t(c.end - FADE / 2)})`).join("+");
    filters.push(
      `[face]crop=${face.size}:${face.size}:${face.x}:${face.y},` +
        `scale=${PIP.size}:${PIP.size},format=rgb24[facesmall]`,
      `[2:v]format=gray[mask]`,
      `[facesmall][mask]alphamerge[circle]`,
      `[${last}][circle]overlay=${PIP.x}:${PIP.y}:enable='${visible}'[withface]`,
      `[withface][3:v]overlay=${PIP.x - 10}:${PIP.y - 10}:enable='${visible}'[withring]`,
    );
    last = "withring";
  }
  filters.push(`[${last}]ass=filename=captions.ass:fontsdir=fonts,format=yuv420p[vout]`);
  if (hasMusic) filters.push(...musicFilters(4 + cues.length));
  return filters.join(";");
}

export interface AssemblyInput {
  doctorVideoPath: string;
  narrationPath: string;
  duration: number;
  segments: ScriptSegment[];
  language: LanguageCode;
  alignment: Alignment | null;
  content: ProcedureContent;
  outputPath: string;
  watermark: string | null;
  musicPath?: string;
  faceCrop?: FaceCrop;
}

/**
 * Builds the final vertical MP4. Only the approved narration is mapped as speech,
 * so audio already inside a provider's video is never duplicated.
 */
export async function assembleVideo(
  input: AssemblyInput,
): Promise<{ captionsExact: boolean; layout: "animated" | "cards" }> {
  const assets = path.join(/* turbopackIgnore: true */ process.cwd(), "assets");
  const work = await mkdtemp(path.join(tmpdir(), "assemble-"));
  try {
    const { captions, windows } = buildTimings(input.segments, input.language, input.duration, input.alignment);
    // A green-screen doctor gets animations behind her; otherwise visual cards are used.
    const screen = await detectGreenScreen(path.resolve(input.doctorVideoPath));
    const scenes = screen ? planScenes(windows, input.content, input.language, input.duration) : [];
    const cues = screen ? [] : planVisuals(windows, input.content, input.language);
    const titles: TimedText[] = screen
      ? scenes.flatMap((s) => (s.title ? [{ start: s.start, end: s.end, text: s.title }] : []))
      : cues.map((c) => ({ start: c.start, end: c.end, text: c.title }));

    // libass reads fonts and captions from the working directory (relative paths
    // avoid FFmpeg filter-escaping problems).
    await mkdir(path.join(work, "fonts"));
    const fonts = new Set([LANGUAGES.en.captionFont.file, LANGUAGES[input.language].captionFont.file]);
    for (const font of fonts) {
      await copyFile(/* turbopackIgnore: true */ path.join(assets, "fonts", font), path.join(work, "fonts", font));
    }
    await writeFile(
      path.join(work, "captions.ass"),
      buildAss({ language: input.language, duration: input.duration, captions, titles, watermark: input.watermark }),
    );

    const visualPath = (name: string) => path.join(assets, "visuals", `${name}.png`);
    const visualInputs = screen
      ? scenes.flatMap((s) => ["-i", path.join(assets, "scenes", `${s.scene}.mp4`)])
      : [
          // Single frames: the filters repeat them for as long as needed.
          "-i", visualPath("pip-mask"),
          "-i", visualPath("pip-ring"),
          ...cues.flatMap((c) => [
            "-loop", "1", "-framerate", String(FPS), "-t", (c.end - c.start).toFixed(2), "-i", visualPath(c.visual),
          ]),
        ];
    const music = Boolean(input.musicPath);
    const args = [
      "-y",
      "-i", path.resolve(input.doctorVideoPath),
      "-i", path.resolve(input.narrationPath),
      ...visualInputs,
      ...(input.musicPath ? ["-stream_loop", "-1", "-i", path.resolve(input.musicPath)] : []),
      "-filter_complex",
      screen ? buildGreenScreenGraph(scenes, music, screen) : buildFilterGraph(cues, music, input.faceCrop),
      "-map", "[vout]",
      "-map", input.musicPath ? "[aout]" : "1:a:0",
      "-t", input.duration.toFixed(2),
      "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "high", "-level", "4.1",
      // Capped bitrate keeps a one-minute video around WhatsApp-friendly sizes.
      "-crf", "23", "-maxrate", "1800k", "-bufsize", "3600k",
      "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
      "-movflags", "+faststart",
      path.resolve(input.outputPath),
    ];
    await runFfmpeg(args, { cwd: work });
    return { captionsExact: Boolean(input.alignment), layout: screen ? "animated" : "cards" };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
