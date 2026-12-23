// Lightweight in-memory sliding-window limiter for engagement endpoints.
// Point farming is ultimately blocked by the unique constraint on
// feed_point_events; this layer slows rapid automated requests per instance.
const buckets = new Map<string, number[]>();
const MAX_BUCKETS = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now(),
): RateLimitResult {
  if (limit <= 0) return { allowed: false, retryAfterMs: windowMs };

  const cutoff = nowMs - windowMs;
  const timestamps = (buckets.get(key) ?? []).filter((time) => time > cutoff);

  if (timestamps.length >= limit) {
    buckets.set(key, timestamps);
    return { allowed: false, retryAfterMs: Math.max(0, timestamps[0] + windowMs - nowMs) };
  }

  timestamps.push(nowMs);
  buckets.set(key, timestamps);

  if (buckets.size > MAX_BUCKETS) {
    for (const [bucketKey, bucketTimes] of buckets) {
      if (!bucketTimes.length || bucketTimes[bucketTimes.length - 1] <= cutoff) {
        buckets.delete(bucketKey);
      }
    }
  }

  return { allowed: true, retryAfterMs: 0 };
}

export function resetRateLimits(): void {
  buckets.clear();
}
