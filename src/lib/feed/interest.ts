export interface InterestSignalRow {
  author_id: string | null;
  topic: string | null;
  weight: number | string | null;
}

export interface InterestProfile {
  authors: Record<string, number>;
  topics: Record<string, number>;
}

export const EMPTY_INTEREST_PROFILE: InterestProfile = { authors: {}, topics: {} };

// Each follow counts as a single affinity signal, the same as one recent like.
export const FOLLOW_INTEREST_WEIGHT = 1;

/**
 * Builds a lightweight interest profile from decayed interaction signals
 * (likes, comments, reposts) plus follow relationships. No ML involved.
 */
export function buildInterestProfile(
  signals: ReadonlyArray<InterestSignalRow>,
  followingIds: Iterable<string>,
): InterestProfile {
  const authors: Record<string, number> = {};
  const topics: Record<string, number> = {};

  for (const signal of signals) {
    const weight = Number(signal.weight);
    if (!Number.isFinite(weight) || weight <= 0) continue;
    if (signal.author_id) {
      authors[signal.author_id] = (authors[signal.author_id] ?? 0) + weight;
    }
    if (signal.topic) {
      topics[signal.topic] = (topics[signal.topic] ?? 0) + weight;
    }
  }

  for (const followedId of followingIds) {
    if (!followedId) continue;
    authors[followedId] = (authors[followedId] ?? 0) + FOLLOW_INTEREST_WEIGHT;
  }

  return { authors, topics };
}
