/** Caption timing and ASS subtitle generation (pure functions). */
import type { LanguageCode } from "@/types/patient";
import type { Alignment, ScriptSegment } from "@/types/video-job";
import { LANGUAGES } from "./languages";
import { joinSegments, SEGMENT_SEPARATOR } from "./script-text";

export interface TimedText {
  start: number;
  end: number;
  text: string;
}

export interface SegmentWindow {
  sectionId: string;
  start: number;
  end: number;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** Visible characters, so combining vowel signs do not inflate line length. */
export const graphemeCount = (text: string) => [...segmenter.segment(text)].length;

/**
 * Time (seconds) at which each code point of the narration starts, from TTS
 * alignment when it matches the text, otherwise spread evenly by position.
 */
export function timeline(text: string, duration: number, alignment: Alignment | null) {
  const length = Array.from(text).length;
  const usable =
    alignment &&
    alignment.characters.join("") === text &&
    alignment.characters.length === length &&
    alignment.character_start_times_seconds.length === length;
  return {
    exact: Boolean(usable),
    at(index: number): number {
      if (index >= length) return duration;
      return usable
        ? Math.min(alignment.character_start_times_seconds[index], duration)
        : (index / length) * duration;
    },
  };
}

function wrapLines(words: string[], maxLineLength: number): string[] {
  const lines: string[] = [];
  for (const word of words) {
    const candidate = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && graphemeCount(candidate) <= maxLineLength) lines[lines.length - 1] = candidate;
    else lines.push(word);
  }
  return lines;
}

/** Wraps each sentence into captions of at most two lines. */
export function chunkText(text: string, maxLineLength: number): string[][] {
  const chunks: string[][] = [];
  const sentences: string[][] = [[]];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    sentences[sentences.length - 1].push(word);
    if (/[.!?।]$/.test(word)) sentences.push([]);
  }
  for (const words of sentences) {
    const lines = wrapLines(words, maxLineLength);
    // With an odd number of lines, the single line goes first, so a sentence
    // never ends with a lone word on screen.
    let i = 0;
    if (lines.length % 2 === 1) chunks.push(lines.slice(0, ++i));
    for (; i < lines.length; i += 2) chunks.push(lines.slice(i, i + 2));
  }
  return chunks;
}

export function buildTimings(
  segments: ScriptSegment[],
  language: LanguageCode,
  duration: number,
  alignment: Alignment | null,
): { captions: TimedText[]; windows: SegmentWindow[] } {
  const spoken = segments.filter((s) => s.text);
  const full = joinSegments(spoken);
  const clock = timeline(full, duration, alignment);
  const captions: TimedText[] = [];
  const windows: SegmentWindow[] = [];
  let offset = 0; // in code points

  for (const segment of spoken) {
    const segmentStart = offset;
    let cursor = offset;
    for (const lines of chunkText(segment.text, LANGUAGES[language].maxCaptionLineLength)) {
      const flat = lines.join(" ");
      const size = Array.from(flat).length;
      captions.push({ start: clock.at(cursor), end: clock.at(cursor + size), text: lines.join("\n") });
      cursor += size + 1;
    }
    offset += Array.from(segment.text).length + SEGMENT_SEPARATOR.length;
    windows.push({ sectionId: segment.sectionId, start: clock.at(segmentStart), end: clock.at(offset) });
  }
  // Hold each caption until the next begins, so text does not flicker.
  captions.forEach((c, i) => {
    c.end = i + 1 < captions.length ? captions[i + 1].start : duration;
  });
  return { captions, windows };
}

export function assTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 100));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(total / 360000)}:${pad(Math.floor(total / 6000) % 60)}:${pad(Math.floor(total / 100) % 60)}.${pad(total % 100)}`;
}

/** Strips ASS override syntax so script text can never alter styling. */
export const escapeAss = (text: string) => text.replace(/[{}\\]/g, "").replace(/\r?\n/g, "\\N");

export function buildAss(options: {
  language: LanguageCode;
  duration: number;
  captions: TimedText[];
  /** Section headings shown while a supporting visual is on screen. */
  titles: TimedText[];
  /** Persistent label, e.g. a demo or unreviewed-content warning. */
  watermark: string | null;
}): string {
  const font = LANGUAGES[options.language].captionFont.family;
  // Colours are &HAABBGGRR. Boxes are fully opaque so the per-line boxes
  // overlap invisibly.
  const style = (name: string, values: string) => `Style: ${name},${values}`;
  const dialogue = (styleName: string, layer: number, t: TimedText) =>
    `Dialogue: ${layer},${assTime(t.start)},${assTime(t.end)},${styleName},,0,0,0,,{\\fad(120,0)}${escapeAss(t.text)}`;
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    style("Caption", `${font},70,&H00FFFFFF,&H00FFFFFF,&H001F0F1B,&H001F0F1B,1,0,0,0,100,100,0,0,3,16,0,2,60,60,140,1`),
    style("Title", `${font},66,&H00751D43,&H00751D43,&H00FFFFFF,&H00FFFFFF,1,0,0,0,100,100,0,0,1,0,0,8,60,60,135,1`),
    style("Watermark", `Noto Sans,32,&H00FFFFFF,&H00FFFFFF,&H00194FB4,&H00194FB4,1,0,0,0,100,100,0,0,3,10,0,8,40,40,36,1`),
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...(options.watermark
      ? [`Dialogue: 3,${assTime(0)},${assTime(options.duration)},Watermark,,0,0,0,,${escapeAss(options.watermark)}`]
      : []),
    ...options.titles.map((t) => dialogue("Title", 1, t)),
    ...options.captions.map((c) => dialogue("Caption", 2, c)),
    "",
  ].join("\n");
}
