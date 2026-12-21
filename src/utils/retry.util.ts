import { SendgridRetryOptions } from '../interfaces/sendgrid-options.interface';

/** Resolved retry settings with every field populated. */
export interface ResolvedRetryOptions {
  retries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  factor: number;
}

export const DEFAULT_RETRY_OPTIONS: ResolvedRetryOptions = {
  retries: 3,
  initialDelayMs: 500,
  maxDelayMs: 10_000,
  factor: 2,
};

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
]);

/**
 * Resolves user supplied retry options. `undefined` means "retries disabled"
 * (the historical behaviour), `{}` means "enabled with defaults".
 */
export function resolveRetryOptions(
  options: SendgridRetryOptions | undefined
): ResolvedRetryOptions {
  if (!options) {
    return { ...DEFAULT_RETRY_OPTIONS, retries: 0 };
  }
  return {
    retries: Math.max(0, Math.floor(options.retries ?? DEFAULT_RETRY_OPTIONS.retries)),
    initialDelayMs: Math.max(0, options.initialDelayMs ?? DEFAULT_RETRY_OPTIONS.initialDelayMs),
    maxDelayMs: Math.max(0, options.maxDelayMs ?? DEFAULT_RETRY_OPTIONS.maxDelayMs),
    factor: Math.max(1, options.factor ?? DEFAULT_RETRY_OPTIONS.factor),
  };
}

/** Extracts the HTTP status code from a SendGrid ResponseError (or similar) if present. */
export function getErrorStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const err = error as { code?: unknown; statusCode?: unknown; response?: { statusCode?: unknown } };
  if (typeof err.code === 'number') return err.code;
  if (typeof err.statusCode === 'number') return err.statusCode;
  if (err.response && typeof err.response.statusCode === 'number') {
    return err.response.statusCode;
  }
  return undefined;
}

/**
 * Returns true for errors that are safe/sensible to retry:
 * HTTP 429 (rate limited), HTTP 5xx and transient network errors.
 * 4xx errors (bad request, auth, forbidden...) are never retried.
 */
export function isRetryableError(error: unknown): boolean {
  const status = getErrorStatusCode(error);
  if (status !== undefined) {
    return status === 429 || (status >= 500 && status <= 599);
  }
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return RETRYABLE_NETWORK_CODES.has(code);
  }
  return false;
}

/** Reads a `Retry-After` header (seconds) from a SendGrid error response, in ms. */
export function getRetryAfterMs(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const headers = (error as { response?: { headers?: Record<string, unknown> } })
    .response?.headers;
  if (!headers) return undefined;
  const raw = headers['retry-after'] ?? headers['Retry-After'];
  const seconds = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/**
 * Computes the delay before the given retry attempt (1-based) using
 * exponential backoff with "full jitter", capped at `maxDelayMs`.
 */
export function computeBackoffDelay(
  attempt: number,
  options: ResolvedRetryOptions,
  random: () => number = Math.random
): number {
  const exp = options.initialDelayMs * Math.pow(options.factor, attempt - 1);
  const capped = Math.min(options.maxDelayMs, exp);
  return Math.round(capped / 2 + random() * (capped / 2));
}

/**
 * Executes `fn`, retrying on retryable errors according to `options`.
 * @param fn - async operation to run
 * @param options - resolved retry options
 * @param onRetry - optional hook invoked before each retry (for logging)
 * @param sleep - injectable sleep (used by tests)
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: ResolvedRetryOptions,
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms))
): Promise<T> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= options.retries || !isRetryableError(error)) {
        throw error;
      }
      attempt += 1;
      const retryAfter = getRetryAfterMs(error);
      const delay =
        retryAfter !== undefined
          ? Math.min(retryAfter, options.maxDelayMs)
          : computeBackoffDelay(attempt, options);
      onRetry?.(attempt, delay, error);
      await sleep(delay);
    }
  }
}
