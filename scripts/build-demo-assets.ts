/**
 * Builds the pre-made DEMO samples (assets/demo/<procedure>-<lang>-<length>.mp3|.mp4) using the same
 * assembler as real generation. Uses macOS "say" voices where installed;
 * otherwise the sample is silent with captions. No paid API is called.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runFfmpeg, probeDuration } from "../lib/ffmpeg";
import { PROCEDURE_CATALOGUE } from "../lib/catalogue";
import { LANGUAGE_CODES, LANGUAGES, SCRIPT_LENGTHS } from "../lib/languages";
import { sectionsFor } from "../lib/procedure-content";
import { countWords, joinSegments } from "../lib/script-text";
import { assembleVideo } from "../lib/video-assembler";
import type { LanguageCode, ScriptLength } from "../types/patient";
import type { ProcedureContent } from "../types/procedure";
import type { Alignment, ScriptSegment } from "../types/video-job";

const load = (slug: string) => JSON.parse(readFileSync(`knowledge/${slug}.json`, "utf8")) as ProcedureContent;
const PROCEDURES = PROCEDURE_CATALOGUE.filter((p) => p.available).map((p) => p.slug);

/** Generic openings: a sample never names a patient. */
const GREETINGS: Record<string, Record<LanguageCode, string>> = {
  "knee-replacement": {
    en: "Hello! This is a sample video about preparing for knee replacement.",
    hi: "नमस्ते! यह घुटना प्रत्यारोपण की तैयारी के बारे में एक नमूना वीडियो है।",
    kn: "ನಮಸ್ಕಾರ! ಇದು ಮೊಣಕಾಲು ಬದಲಾವಣೆಯ ಸಿದ್ಧತೆಯ ಬಗ್ಗೆ ಮಾದರಿ ವೀಡಿಯೊ.",
  },
  "gallbladder-removal": {
    en: "Hello! This is a sample video about preparing for gallbladder removal.",
    hi: "नमस्ते! यह पित्ताशय निकालने की सर्जरी की तैयारी के बारे में एक नमूना वीडियो है।",
    kn: "ನಮಸ್ಕಾರ! ಇದು ಪಿತ್ತಕೋಶದ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆಯ ಸಿದ್ಧತೆಯ ಬಗ್ಗೆ ಮಾದರಿ ವೀಡಿಯೊ.",
  },
};
const WATERMARK = "DEMO SAMPLE · ILLUSTRATED PRESENTER\nNot generated for this patient";
const VOICES: Partial<Record<LanguageCode, string>> = { en: "Samantha", hi: "Lekha" };

function hasVoice(voice: string): boolean {
  try {
    return execFileSync("say", ["-v", "?"], { encoding: "utf8" }).split("\n").some((l) => l.startsWith(`${voice} `));
  } catch {
    return false;
  }
}

async function build(procedure: string, language: LanguageCode, length: ScriptLength, work: string) {
  const name = `${procedure}-${language}-${length}`;
  const content = load(procedure);
  const segments: ScriptSegment[] = [
    { sectionId: "greeting", text: GREETINGS[procedure][language] },
    ...sectionsFor(content, length).map((s) => ({ sectionId: s.id, text: s.narration[length]![language] })),
    { sectionId: "closing", text: content.closing[length][language] },
  ];
  const voice = VOICES[language] && hasVoice(VOICES[language]!) ? VOICES[language]! : null;

  // One audio clip per segment gives exact section boundaries for captions.
  const clips: { file: string; duration: number }[] = [];
  for (const [i, segment] of segments.entries()) {
    const file = path.join(work, `${name}-${i}.wav`);
    if (voice) {
      const raw = path.join(work, `${name}-${i}.aiff`);
      execFileSync("say", ["-v", voice, "-r", "160", "-o", raw, segment.text]);
      await runFfmpeg(["-y", "-i", raw, "-af", "apad=pad_dur=0.35", "-ar", "44100", "-ac", "1", file]);
    } else {
      const seconds = Math.max(2.5, countWords(segment.text) / LANGUAGES[language].wordsPerSecond);
      await runFfmpeg(["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", seconds.toFixed(2), file]);
    }
    clips.push({ file, duration: await probeDuration(file) });
  }

  const list = path.join(work, `${name}-audio.txt`);
  writeFileSync(list, clips.map((c) => `file '${c.file}'`).join("\n"));
  const narration = path.resolve(`assets/demo/${name}.mp3`);
  await runFfmpeg(["-y", "-f", "concat", "-safe", "0", "-i", list, "-c:a", "libmp3lame", "-b:a", "96k", narration]);
  const duration = await probeDuration(narration);

  const alignment: Alignment = { characters: [], character_start_times_seconds: [], character_end_times_seconds: [] };
  let clock = 0;
  const full = joinSegments(segments);
  segments.forEach((segment, i) => {
    const chars = Array.from(i < segments.length - 1 ? `${segment.text} ` : segment.text);
    const spoken = clips[i].duration - 0.35;
    chars.forEach((c, j) => {
      alignment.characters.push(c);
      alignment.character_start_times_seconds.push(clock + (j / chars.length) * spoken);
      alignment.character_end_times_seconds.push(clock + ((j + 1) / chars.length) * spoken);
    });
    clock += clips[i].duration;
  });
  if (alignment.characters.join("") !== full) throw new Error("Alignment does not match the narration text.");

  // Placeholder mouth movement driven by loudness. This is NOT lip sync.
  const pcm = (await runFfmpeg(["-i", narration, "-f", "s16le", "-ac", "1", "-ar", "8000", "-"])).stdout;
  const STEP = 0.125;
  const samplesPerStep = 8000 * STEP;
  const frames: boolean[] = [];
  for (let start = 0; start < pcm.length / 2; start += samplesPerStep) {
    let sum = 0;
    let n = 0;
    for (let i = start; i < start + samplesPerStep && i * 2 + 1 < pcm.length; i++, n++) {
      sum += pcm.readInt16LE(i * 2) ** 2;
    }
    const loud = Math.sqrt(sum / Math.max(1, n)) > 600;
    frames.push(loud && !(frames.at(-1) ?? false));
  }
  const mouth = path.join(work, `${name}-frames.txt`);
  const frame = (open: boolean) => path.resolve(`assets/doctor/demo-${open ? "open" : "closed"}.png`);
  writeFileSync(
    mouth,
    ["ffconcat version 1.0", ...frames.flatMap((open) => [`file '${frame(open)}'`, `duration ${STEP}`])].join("\n"),
  );
  const doctorVideo = path.join(work, `${name}-doctor.mp4`);
  await runFfmpeg([
    "-y", "-f", "concat", "-safe", "0", "-i", mouth, "-vf", "fps=30,format=yuv420p",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", doctorVideo,
  ]);

  const output = path.resolve(`assets/demo/${name}.mp4`);
  await assembleVideo({
    doctorVideoPath: doctorVideo,
    narrationPath: narration,
    duration,
    segments,
    language,
    alignment,
    content,
    outputPath: output,
    watermark: voice ? WATERMARK : `${WATERMARK} · No narration voice`,
  });
  console.log(`${name}: ${duration.toFixed(1)}s (target ${SCRIPT_LENGTHS[length].min}-${SCRIPT_LENGTHS[length].max}), ${voice ? `voice ${voice}` : "silent (captions only)"}`);
}

const work = mkdtempSync(path.join(tmpdir(), "demo-assets-"));
try {
  // Optional filters, e.g. "npm run assets:demo -- gallbladder-removal" or "-- standard".
  const filters = process.argv.slice(2);
  const wanted = (value: string, all: readonly string[]) =>
    !filters.some((f) => all.includes(f)) || filters.includes(value);
  for (const procedure of PROCEDURES.filter((p) => wanted(p, PROCEDURES))) {
    for (const language of LANGUAGE_CODES) {
      for (const length of (["short", "standard"] as const).filter((l) => wanted(l, ["short", "standard"]))) {
        await build(procedure, language, length, work);
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
