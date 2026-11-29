/** Pure helpers shared by the server and the review screen. */
import type { ScriptSegment } from "@/types/video-job";

export const SEGMENT_SEPARATOR = " ";

export function joinSegments(segments: ScriptSegment[]): string {
  return segments.map((s) => s.text).filter(Boolean).join(SEGMENT_SEPARATOR);
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function estimateSeconds(text: string, wordsPerSecond: number): number {
  return Math.round(countWords(text) / wordsPerSecond);
}
