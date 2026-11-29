import "server-only";
import { getConfig } from "./config";
import { ProviderHttpError } from "./provider-error";

export class ElevenLabsError extends ProviderHttpError {
  constructor(httpStatus: number, code: string, message: string) {
    super(httpStatus, code, message);
    this.name = "ElevenLabsError";
  }
}

const HINTS: Record<number, string> = {
  401: "Check ELEVENLABS_API_KEY and its permissions.",
  402: "Your plan or credit balance does not allow this. The Image & Video API needs a Pro plan or above.",
  403: "The API key is not allowed to do this (check key scopes and IP restrictions).",
  429: "Rate or concurrency limit reached. Wait a moment and retry.",
};

async function toError(response: Response): Promise<ElevenLabsError> {
  let code = "unknown_error";
  let message = response.statusText;
  try {
    const body = (await response.json()) as { detail?: unknown };
    const detail = body.detail;
    if (Array.isArray(detail)) {
      code = "validation_error";
      message = detail.map((d: { msg?: string }) => d.msg).join("; ");
    } else if (detail && typeof detail === "object") {
      const d = detail as { code?: string; status?: string; type?: string; message?: string };
      code = d.code ?? d.status ?? d.type ?? code;
      message = d.message ?? message;
    } else if (typeof detail === "string") {
      message = detail;
    }
  } catch {
    // Non-JSON error body: keep the status text.
  }
  const hint = HINTS[response.status] ? ` ${HINTS[response.status]}` : "";
  return new ElevenLabsError(
    response.status,
    code,
    `ElevenLabs error ${response.status} (${code}): ${message.slice(0, 300)}.${hint}`,
  );
}

export async function elevenLabsFetch(
  pathname: string,
  options: { apiKey: string; method?: "GET" | "POST"; body?: unknown; timeoutMs: number },
): Promise<unknown> {
  const response = await fetch(`${getConfig().elevenLabs.baseUrl}${pathname}`, {
    method: options.method ?? "GET",
    headers: {
      "xi-api-key": options.apiKey,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(options.timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) throw await toError(response);
  return response.json();
}
