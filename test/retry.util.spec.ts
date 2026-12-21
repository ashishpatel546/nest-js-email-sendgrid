import {
  computeBackoffDelay,
  getRetryAfterMs,
  isRetryableError,
  resolveRetryOptions,
  withRetry,
} from '../src/utils/retry.util';

describe('retry util', () => {
  it('resolves options', () => {
    expect(resolveRetryOptions(undefined).retries).toBe(0);
    expect(resolveRetryOptions({}).retries).toBe(3);
    expect(resolveRetryOptions({ retries: -1 }).retries).toBe(0);
  });

  it('classifies errors', () => {
    expect(isRetryableError({ code: 429 })).toBe(true);
    expect(isRetryableError({ code: 502 })).toBe(true);
    expect(isRetryableError({ code: 400 })).toBe(false);
    expect(isRetryableError({ code: 'ECONNRESET' })).toBe(true);
    expect(isRetryableError(new Error('x'))).toBe(false);
    expect(isRetryableError(null)).toBe(false);
  });

  it('reads Retry-After', () => {
    expect(getRetryAfterMs({ response: { headers: { 'retry-after': '2' } } })).toBe(2000);
    expect(getRetryAfterMs({ response: { headers: {} } })).toBeUndefined();
  });

  it('computes capped exponential backoff with jitter', () => {
    const opts = { retries: 5, initialDelayMs: 100, maxDelayMs: 1000, factor: 2 };
    expect(computeBackoffDelay(1, opts, () => 1)).toBe(100);
    expect(computeBackoffDelay(1, opts, () => 0)).toBe(50);
    expect(computeBackoffDelay(3, opts, () => 1)).toBe(400);
    expect(computeBackoffDelay(10, opts, () => 1)).toBe(1000);
  });

  it('withRetry retries then succeeds and uses Retry-After', async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const fn = jest
      .fn()
      .mockRejectedValueOnce({ code: 429, response: { headers: { 'retry-after': '1' } } })
      .mockResolvedValueOnce('ok');
    const onRetry = jest.fn();
    await expect(
      withRetry(fn, resolveRetryOptions({ retries: 1 }), onRetry, sleep)
    ).resolves.toBe('ok');
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
