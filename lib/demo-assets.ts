import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import type { LanguageCode, ScriptLength } from "@/types/patient";
import { AppError } from "./errors";

/** Pre-built sample media shipped with the repository (see npm run assets:demo). */
export function demoAssetPath(
  procedure: string,
  language: LanguageCode,
  length: ScriptLength,
  kind: "mp3" | "mp4",
): string {
  const name = `${procedure}-${language}-${length}.${kind}`;
  const file = path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "demo", name);
  if (!existsSync(/* turbopackIgnore: true */ file)) {
    throw new AppError(`Demo asset ${name} is missing. Run: npm run assets:demo`, 500);
  }
  return file;
}
