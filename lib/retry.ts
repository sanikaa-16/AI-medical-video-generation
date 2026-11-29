export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface RetryOptions {
  attempts: number;
  baseDelayMs: number;
  shouldRetry: (error: unknown) => boolean;
}

/** Exponential backoff with jitter. Only retry calls that are safe to repeat. */
export async function withRetry<T>(task: () => Promise<T>, options: RetryOptions): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= options.attempts || !options.shouldRetry(error)) throw error;
      await sleep(options.baseDelayMs * 2 ** (attempt - 1) * (1 + Math.random() * 0.25));
    }
  }
}
