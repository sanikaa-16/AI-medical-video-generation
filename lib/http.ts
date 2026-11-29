import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { AppError, safeMessage } from "./errors";
import { fieldErrors, jobIdSchema } from "./validation";

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * CSRF protection for state-changing requests: JSON only (a cross-site form
 * cannot send it without a CORS preflight) and a matching Origin when present.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    // "null" or malformed origin.
  }
  if (originHost !== host) throw new AppError("Cross-origin request blocked.", 403);
}

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new AppError("Send the request as JSON.", 415);
  }
  const raw = await request.text();
  if (raw.length > 50_000) throw new AppError("The request is too large.", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new AppError("The request was not valid JSON.", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    throw new AppError(Object.values(errors)[0], 400, errors);
  }
  return parsed.data;
}

export async function jobIdFrom(params: Promise<{ id: string }>): Promise<string> {
  const { id } = await params;
  if (!jobIdSchema.safeParse(id).success) throw new AppError("That video request was not found.", 404);
  return id;
}

export async function handle(task: () => Promise<Response>): Promise<Response> {
  try {
    return await task();
  } catch (error) {
    const status = error instanceof AppError ? error.status : 500;
    const fields = error instanceof AppError ? error.fieldErrors : undefined;
    return json({ error: safeMessage(error), fieldErrors: fields }, status);
  }
}
