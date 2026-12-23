export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;

/**
 * Linear decay factor in [0, 1]: max(0, 1 - elapsedMinutes / validityMinutes).
 * Each point event carries its own timestamp and validity window, so nothing
 * can reset or extend the lifetime of an earlier event.
 */
export function decayFactor(createdAtMs: number, nowMs: number, validityMinutes: number): number {
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(nowMs) || validityMinutes <= 0) return 0;
  const elapsedMinutes = Math.max(0, (nowMs - createdAtMs) / MS_PER_MINUTE);
  return Math.max(0, 1 - elapsedMinutes / validityMinutes);
}

/** Remaining points = originalPoints * max(0, 1 - elapsedMinutes / validityMinutes). */
export function remainingPoints(
  originalPoints: number,
  createdAtMs: number,
  nowMs: number,
  validityMinutes = 60,
): number {
  const factor = decayFactor(createdAtMs, nowMs, validityMinutes);
  if (factor <= 0) return 0;
  return originalPoints * factor;
}
