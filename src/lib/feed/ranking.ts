import type { FeedConfig } from './config';
import { MS_PER_HOUR } from './decay';
import type { InterestProfile } from './interest';

export type FeedSource = 'following' | 'discovery';
export type FeedSlot = 'algorithmic' | 'chronological';

/**
 * Normalized input for one candidate post. Everything the ranker needs is
 * resolved by the server before scoring so ranking stays pure and deterministic.
 */
export interface FeedCandidate {
  id: string;
  authorId: string;
  authorIsPublic: boolean;
  topic: string | null;
  createdAtMs: number;
  isFollowingAuthor: boolean;
  isSelf: boolean;
  isHidden: boolean;
  isBlocked: boolean;
  isArchived: boolean;
  isDistributedToViewer: boolean;
  activeBoostPoints: number;
  activeEngagementPoints: number;
  recentEngagementPoints: number;
  uniqueLikes: number;
  uniqueCommenters: number;
  uniqueReposters: number;
  lastEngagementAtMs: number | null;
  totalDistributed: number;
  viewerExposures: number;
  openReports: number;
}

export interface FeedViewerContext {
  nowMs: number;
  config: FeedConfig;
  interest: InterestProfile;
  /** Number of profiles that could ever receive a post (profiles minus the author). */
  eligibleAudienceSize: number;
  initialAuthorCounts?: Record<string, number>;
}

export interface FeedScoreBreakdown {
  engagement: number;
  boost: number;
  freshness: number;
  interest: number;
  velocity: number;
  negativePenalty: number;
  exposurePenalty: number;
  diversityAdjustment: number;
  baseScore: number;
  finalScore: number;
}

export interface EligibleCandidate {
  candidate: FeedCandidate;
  source: FeedSource;
}

export interface RankedCandidate extends EligibleCandidate {
  breakdown: FeedScoreBreakdown;
}

export interface ComposedFeedItem {
  candidate: FeedCandidate;
  source: FeedSource | 'chronological';
  slot: FeedSlot;
  breakdown: FeedScoreBreakdown;
}

/** Saturating normalization: maps [0, infinity) into [0, 1). */
export function normalizeSaturating(value: number, scale: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (!Number.isFinite(scale) || scale <= 0) return 0;
  return value / (value + scale);
}

/** Exponential freshness: 1 at publish, 0.5 after one half-life. */
export function freshnessScore(createdAtMs: number, nowMs: number, halfLifeHours: number): number {
  if (halfLifeHours <= 0) return 0;
  const ageHours = Math.max(0, (nowMs - createdAtMs) / MS_PER_HOUR);
  return Math.pow(0.5, ageHours / halfLifeHours);
}

export function isDiscoveryEligible(candidate: FeedCandidate, ctx: FeedViewerContext): boolean {
  const { config } = ctx;

  // Privacy always overrides ranking: non-followers never receive private content.
  if (!candidate.authorIsPublic) return false;

  // Reported content stops algorithmic discovery once the threshold is reached.
  if (candidate.openReports >= config.ranking.reportSuppressionThreshold) return false;

  // Targeted initial distribution (stages 1-3).
  if (candidate.isDistributedToViewer) return true;

  // Engagement-based renewed distribution after (or during) the boost window.
  if (candidate.activeEngagementPoints > 0) return true;

  // If fewer than 100 eligible users exist, the target is saturated and every
  // remaining eligible user may receive the post while its boost is active.
  const target = Math.min(config.distribution.targetUniqueUsers, Math.max(0, ctx.eligibleAudienceSize));
  const boostActive = candidate.activeBoostPoints > 0;
  if (boostActive && candidate.totalDistributed >= target) return true;

  return false;
}

export function isEligibleForViewer(candidate: FeedCandidate, ctx: FeedViewerContext): boolean {
  // Hard exclusions: negative feedback and privacy are never outweighed by score.
  if (candidate.isArchived || candidate.isHidden || candidate.isBlocked) return false;

  // Private author content is only for the author and existing followers.
  if (!candidate.authorIsPublic && !candidate.isSelf && !candidate.isFollowingAuthor) return false;

  if (candidate.isSelf || candidate.isFollowingAuthor) return true;

  return isDiscoveryEligible(candidate, ctx);
}

export function selectEligibleCandidates(candidates: ReadonlyArray<FeedCandidate>, ctx: FeedViewerContext): EligibleCandidate[] {
  const eligible: EligibleCandidate[] = [];
  for (const candidate of candidates) {
    if (!isEligibleForViewer(candidate, ctx)) continue;
    eligible.push({
      candidate,
      source: candidate.isSelf || candidate.isFollowingAuthor ? 'following' : 'discovery',
    });
  }
  return eligible;
}

export function computeInterestScore(candidate: FeedCandidate, ctx: FeedViewerContext): number {
  const { authors, topics } = ctx.interest;
  const authorAffinity = authors[candidate.authorId] ?? 0;
  const topicAffinity = candidate.topic ? (topics[candidate.topic] ?? 0) : 0;
  const raw = authorAffinity + ctx.config.ranking.interestTopicWeight * topicAffinity;
  return normalizeSaturating(raw, ctx.config.ranking.interestScale);
}

export function scoreCandidate(candidate: FeedCandidate, ctx: FeedViewerContext): FeedScoreBreakdown {
  const { config } = ctx;
  const { ranking } = config;
  const { weights } = ranking;

  const engagement = normalizeSaturating(candidate.activeEngagementPoints, ranking.engagementScale);
  const boost = Math.min(1, Math.max(0, candidate.activeBoostPoints / config.initialBoostPoints));
  const freshness = freshnessScore(candidate.createdAtMs, ctx.nowMs, ranking.freshnessHalfLifeHours);
  const interest = computeInterestScore(candidate, ctx);
  const velocity = normalizeSaturating(candidate.recentEngagementPoints, ranking.velocityScale);

  const negativePenalty = Math.min(
    ranking.maxNegativePenalty,
    Math.max(0, candidate.openReports) * ranking.negativeReportPenalty,
  );
  const exposurePenalty = Math.min(
    ranking.maxExposurePenalty,
    Math.max(0, candidate.viewerExposures) * ranking.exposurePenaltyPerImpression,
  );

  const baseScore =
    engagement * weights.engagement +
    boost * weights.boost +
    freshness * weights.freshness +
    interest * weights.interest +
    velocity * weights.velocity -
    negativePenalty -
    exposurePenalty;

  return {
    engagement,
    boost,
    freshness,
    interest,
    velocity,
    negativePenalty,
    exposurePenalty,
    diversityAdjustment: 0,
    baseScore,
    finalScore: baseScore,
  };
}

function compareScored(
  a: { breakdown: FeedScoreBreakdown; candidate: FeedCandidate },
  b: { breakdown: FeedScoreBreakdown; candidate: FeedCandidate },
): number {
  if (b.breakdown.finalScore !== a.breakdown.finalScore) return b.breakdown.finalScore - a.breakdown.finalScore;
  if (b.breakdown.baseScore !== a.breakdown.baseScore) return b.breakdown.baseScore - a.breakdown.baseScore;
  if (b.candidate.createdAtMs !== a.candidate.createdAtMs) return b.candidate.createdAtMs - a.candidate.createdAtMs;
  return a.candidate.id < b.candidate.id ? -1 : a.candidate.id > b.candidate.id ? 1 : 0;
}

/**
 * Deterministic greedy ranking with a diversity adjustment. Each already
 * selected post from the same creator reduces the next creator-diversity bonus:
 * bonus = weight / (1 + repeatCount * 2).
 */
export function rankCandidates(eligible: ReadonlyArray<EligibleCandidate>, ctx: FeedViewerContext): RankedCandidate[] {
  const diversityWeight = ctx.config.ranking.weights.diversity;
  const authorCounts: Record<string, number> = { ...(ctx.initialAuthorCounts ?? {}) };

  const remaining = eligible.map((item) => {
    const base = scoreCandidate(item.candidate, ctx);
    return { item, breakdown: base, repeatCount: 0, diversityAdjustment: 0 };
  });
  for (const entry of remaining) {
    entry.repeatCount = authorCounts[entry.item.candidate.authorId] ?? 0;
    entry.diversityAdjustment = diversityWeight / (1 + entry.repeatCount * 2);
  }

  const ranked: RankedCandidate[] = [];

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestBreakdown = withDiversity(remaining[0].breakdown, remaining[0].diversityAdjustment);
    let bestEntry = { breakdown: bestBreakdown, candidate: remaining[0].item.candidate };

    for (let index = 1; index < remaining.length; index += 1) {
      const entry = remaining[index];
      const breakdown = withDiversity(entry.breakdown, entry.diversityAdjustment);
      if (compareScored({ breakdown, candidate: entry.item.candidate }, bestEntry) < 0) {
        bestIndex = index;
        bestBreakdown = breakdown;
        bestEntry = { breakdown, candidate: entry.item.candidate };
      }
    }

    const chosen = remaining.splice(bestIndex, 1)[0];
    ranked.push({
      candidate: chosen.item.candidate,
      source: chosen.item.source,
      breakdown: bestBreakdown,
    });

    const authorId = chosen.item.candidate.authorId;
    authorCounts[authorId] = (authorCounts[authorId] ?? 0) + 1;

    // Recompute diversity adjustment for the remaining entries from this author.
    for (const entry of remaining) {
      if (entry.item.candidate.authorId !== authorId) continue;
      entry.repeatCount = authorCounts[authorId];
      entry.diversityAdjustment = diversityWeight / (1 + entry.repeatCount * 2);
    }
  }

  return ranked;
}

function withDiversity(base: FeedScoreBreakdown, diversityAdjustment: number): FeedScoreBreakdown {
  return {
    ...base,
    diversityAdjustment,
    finalScore: base.baseScore + diversityAdjustment,
  };
}

/**
 * Builds a deterministic page composition schedule. With 10 slots and 7
 * algorithmic slots the chronological slots land at positions 3, 6 and 9.
 */
export function buildSlotSchedule(total: number, algorithmicCount: number): FeedSlot[] {
  const safeTotal = Math.max(0, Math.floor(total));
  const safeAlgo = Math.min(safeTotal, Math.max(0, Math.floor(algorithmicCount)));
  const chronoCount = safeTotal - safeAlgo;
  const slots: FeedSlot[] = [];
  let previousBoundary = 0;
  for (let i = 0; i < safeTotal; i += 1) {
    const boundary = Math.floor(((i + 1) * chronoCount + 1e-9) / safeTotal);
    slots.push(boundary > previousBoundary ? 'chronological' : 'algorithmic');
    previousBoundary = boundary;
  }
  return slots;
}

function sortChronological(candidates: ReadonlyArray<FeedCandidate>): FeedCandidate[] {
  return [...candidates].sort((a, b) => {
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Hybrid composition: interleaves the algorithmic ranking with recent
 * chronological eligible content according to the configured ratios, while
 * enforcing per-page creator limits and deduplication.
 */
export function composeHybridPage(
  ranked: ReadonlyArray<RankedCandidate>,
  eligible: ReadonlyArray<EligibleCandidate>,
  ctx: FeedViewerContext,
  pageSize: number,
): ComposedFeedItem[] {
  const { config } = ctx;
  const total = Math.max(0, Math.floor(pageSize));
  if (total === 0) return [];

  const byId = new Map<string, RankedCandidate>();
  for (const item of ranked) byId.set(item.candidate.id, item);

  const chronoMinMs = ctx.nowMs - config.chronologicalWindowHours * MS_PER_HOUR;
  const chronological = sortChronological(
    eligible
      .map((item) => item.candidate)
      .filter((candidate) => candidate.createdAtMs >= chronoMinMs),
  );

  const algoRatio = config.hybrid.algorithmicRatio;
  const baseAlgoCount = Math.round(total * algoRatio);
  // Guarantee the exact total when both pools are available: the schedule below
  // pads the algorithmic count so algo + chronological equals the page size.
  const algoCount = Math.min(total, Math.max(0, baseAlgoCount));
  const schedule = buildSlotSchedule(total, algoCount);

  const pickedIds = new Set<string>();
  const authorCounts: Record<string, number> = {};
  const maxPerCreator = Math.max(1, config.ranking.maxPostsPerCreatorPerPage);

  let rankedPointer = 0;
  let chronoPointer = 0;
  const result: ComposedFeedItem[] = [];

  const canTake = (candidate: FeedCandidate): boolean => {
    if (pickedIds.has(candidate.id)) return false;
    return (authorCounts[candidate.authorId] ?? 0) < maxPerCreator;
  };

  const takeRanked = (): ComposedFeedItem | null => {
    while (rankedPointer < ranked.length) {
      const entry = ranked[rankedPointer];
      rankedPointer += 1;
      if (!canTake(entry.candidate)) continue;
      return { candidate: entry.candidate, source: entry.source, slot: 'algorithmic', breakdown: entry.breakdown };
    }
    return null;
  };

  const takeChronological = (): ComposedFeedItem | null => {
    while (chronoPointer < chronological.length) {
      const candidate = chronological[chronoPointer];
      chronoPointer += 1;
      if (!canTake(candidate)) continue;
      const entry = byId.get(candidate.id);
      const breakdown: FeedScoreBreakdown = entry
        ? entry.breakdown
        : { ...scoreCandidate(candidate, ctx), diversityAdjustment: 0 };
      return { candidate, source: 'chronological', slot: 'chronological', breakdown };
    }
    return null;
  };

  const accept = (item: ComposedFeedItem) => {
    pickedIds.add(item.candidate.id);
    authorCounts[item.candidate.authorId] = (authorCounts[item.candidate.authorId] ?? 0) + 1;
    result.push(item);
  };

  for (const slot of schedule) {
    if (result.length >= total) break;
    let item: ComposedFeedItem | null = slot === 'algorithmic' ? takeRanked() : takeChronological();
    if (!item) item = slot === 'algorithmic' ? takeChronological() : takeRanked();
    if (!item) break;
    accept(item);
  }

  return result;
}

/** Following-only feed: ranked by the same signals, without the chronological mix. */
export function composeFollowingPage(
  ranked: ReadonlyArray<RankedCandidate>,
  config: FeedConfig,
  pageSize: number,
): ComposedFeedItem[] {
  const total = Math.max(0, Math.floor(pageSize));
  const maxPerCreator = Math.max(1, config.ranking.maxPostsPerCreatorPerPage);
  const pickedIds = new Set<string>();
  const authorCounts: Record<string, number> = {};
  const result: ComposedFeedItem[] = [];

  for (const entry of ranked) {
    if (result.length >= total) break;
    if (pickedIds.has(entry.candidate.id)) continue;
    if ((authorCounts[entry.candidate.authorId] ?? 0) >= maxPerCreator) continue;
    pickedIds.add(entry.candidate.id);
    authorCounts[entry.candidate.authorId] = (authorCounts[entry.candidate.authorId] ?? 0) + 1;
    result.push({
      candidate: entry.candidate,
      source: entry.source,
      slot: 'algorithmic',
      breakdown: entry.breakdown,
    });
  }

  return result;
}
