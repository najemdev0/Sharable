const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FeedCursorState {
  seen: string[];
  authors: Record<string, number>;
}

const MAX_SEEN_IDS = 400;
const MAX_AUTHOR_ENTRIES = 100;

export function emptyCursorState(): FeedCursorState {
  return { seen: [], authors: {} };
}

export function encodeFeedCursor(state: FeedCursorState): string {
  const payload = { v: 1, s: state.seen.slice(-MAX_SEEN_IDS), a: state.authors };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeFeedCursor(raw: string | null | undefined): FeedCursorState {
  if (!raw || typeof raw !== 'string' || raw.length > 32_000) return emptyCursorState();
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed || parsed.v !== 1) return emptyCursorState();

    const seen = Array.isArray(parsed.s)
      ? parsed.s.filter((id: unknown): id is string => typeof id === 'string' && UUID_PATTERN.test(id)).slice(-MAX_SEEN_IDS)
      : [];

    const authors: Record<string, number> = {};
    if (parsed.a && typeof parsed.a === 'object') {
      for (const [authorId, count] of Object.entries(parsed.a as Record<string, unknown>)) {
        if (!UUID_PATTERN.test(authorId)) continue;
        const numeric = Number(count);
        if (!Number.isFinite(numeric) || numeric <= 0) continue;
        authors[authorId] = Math.min(1000, Math.floor(numeric));
        if (Object.keys(authors).length >= MAX_AUTHOR_ENTRIES) break;
      }
    }

    return { seen, authors };
  } catch {
    return emptyCursorState();
  }
}

/**
 * Advances a cursor after a page is served. Seen ids keep the session free of
 * repeated posts; author counts feed the diversity adjustment on later pages.
 */
export function advanceCursor(
  previous: FeedCursorState,
  pickedIds: ReadonlyArray<string>,
  pickedAuthorIds: ReadonlyArray<string>,
): FeedCursorState {
  const seenSet = new Set(previous.seen);
  for (const id of pickedIds) {
    if (UUID_PATTERN.test(id)) seenSet.add(id);
  }
  const seen = Array.from(seenSet).slice(-MAX_SEEN_IDS);

  const authors: Record<string, number> = { ...previous.authors };
  for (const authorId of pickedAuthorIds) {
    if (!UUID_PATTERN.test(authorId)) continue;
    authors[authorId] = Math.min(1000, (authors[authorId] ?? 0) + 1);
  }
  const trimmedAuthors: Record<string, number> = Object.fromEntries(
    Object.entries(authors)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_AUTHOR_ENTRIES),
  );

  return { seen, authors: trimmedAuthors };
}
