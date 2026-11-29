import "server-only";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { AppError } from "./errors";
import { getStorage } from "./storage";

/** Parses a single "bytes=a-b" range. Returns "invalid" if unsatisfiable. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header) : null;
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end || start >= size ? "invalid" : { start, end };
}

/**
 * Serves a private media object. Cloud storage: redirect to a 5-minute signed
 * URL. Local storage: stream with Range support (required by mobile players).
 */
export async function mediaResponse(
  request: Request,
  key: string,
  options: { contentType: string; downloadName?: string },
): Promise<Response> {
  const storage = getStorage();
  const signed = await storage.signedUrl(key, 300, options.downloadName);
  if (signed) {
    return new Response(null, { status: 302, headers: { Location: signed, "Cache-Control": "private, no-store" } });
  }
  const size = await storage.size(key);
  const file = storage.localPath(key);
  if (!size || !file) throw new AppError("The media file was not found.", 404);

  const headers = new Headers({
    "Content-Type": options.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (options.downloadName) headers.set("Content-Disposition", `attachment; filename="${options.downloadName}"`);

  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid") {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  headers.set("Content-Length", String(end - start + 1));
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  const stream = Readable.toWeb(createReadStream(/* turbopackIgnore: true */ file, { start, end }));
  return new Response(stream as ReadableStream, { status: range ? 206 : 200, headers });
}
