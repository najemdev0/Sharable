import { VALID_TOPICS } from './config';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function normalizeTopic(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40) return null;
  const match = VALID_TOPICS.find((topic) => topic.toLowerCase() === trimmed.toLowerCase());
  return match ?? null;
}

export function validateCommentContent(value: unknown, maxLength: number): { ok: boolean; content?: string; error?: string } {
  if (typeof value !== 'string') return { ok: false, error: 'Comment is required' };
  const content = value.trim();
  if (content.length === 0) return { ok: false, error: 'Comment is required' };
  if (content.length > maxLength) return { ok: false, error: `Comment must be ${maxLength} characters or fewer` };
  return { ok: true, content };
}

export function validateReportReason(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return 'other';
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed || 'other';
}

export function clampPageSize(value: unknown, defaultSize: number, maxSize: number): number {
  const parsed = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(parsed)) return defaultSize;
  return Math.min(maxSize, Math.max(1, Math.floor(parsed)));
}
