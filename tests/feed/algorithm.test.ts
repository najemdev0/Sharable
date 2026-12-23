import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_INITIAL_BOOST_POINTS,
  ENGAGEMENT_POINTS,
  DISTRIBUTION_STAGES,
  INITIAL_TARGET_UNIQUE_USERS,
  VALID_TOPICS,
  getFeedConfig,
} from '../../src/lib/feed/config';
import { decayFactor, remainingPoints } from '../../src/lib/feed/decay';
import { buildInterestProfile } from '../../src/lib/feed/interest';
import {
  buildSlotSchedule,
  composeFollowingPage,
  composeHybridPage,
  isDiscoveryEligible,
  isEligibleForViewer,
  normalizeSaturating,
  rankCandidates,
  scoreCandidate,
  selectEligibleCandidates,
  type FeedCandidate,
  type FeedViewerContext,
} from '../../src/lib/feed/ranking';
import { advanceCursor, decodeFeedCursor, encodeFeedCursor } from '../../src/lib/feed/cursor';
import { checkRateLimit, resetRateLimits } from '../../src/lib/feed/rate-limit';
import {
  clampPageSize,
  isValidUuid,
  normalizeTopic,
  validateCommentContent,
} from '../../src/lib/feed/validation';

const MINUTE = 60_000;
const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const AUTHOR = '11111111-1111-4111-8111-111111111111';
const AUTHOR_B = '22222222-2222-4222-8222-222222222222';
const VIEWER = '33333333-3333-4333-8333-333333333333';

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function makeCandidate(overrides: Partial<FeedCandidate> = {}): FeedCandidate {
  return {
    id: uuid(1),
    authorId: AUTHOR,
    authorIsPublic: true,
    topic: null,
    createdAtMs: NOW - MINUTE,
    isFollowingAuthor: false,
    isSelf: false,
    isHidden: false,
    isBlocked: false,
    isArchived: false,
    isDistributedToViewer: false,
    activeBoostPoints: 0,
    activeEngagementPoints: 0,
    recentEngagementPoints: 0,
    uniqueLikes: 0,
    uniqueCommenters: 0,
    uniqueReposters: 0,
    lastEngagementAtMs: null,
    totalDistributed: 0,
    viewerExposures: 0,
    openReports: 0,
    ...overrides,
  };
}

function makeCtx(overrides: Partial<FeedViewerContext> = {}): FeedViewerContext {
  return {
    nowMs: NOW,
    config: getFeedConfig(),
    interest: { authors: {}, topics: {} },
    eligibleAudienceSize: 500,
    ...overrides,
  };
}

test('selected algorithm configuration matches the approved setup', () => {
  const config = getFeedConfig();
  assert.equal(DEFAULT_INITIAL_BOOST_POINTS, 100);
  assert.equal(config.initialBoostPoints, 100);
  assert.equal(config.initialBoostMinutes, 60);
  assert.equal(config.pointValidityMinutes, 60);
  assert.deepEqual(config.engagementPoints, { like: 1, comment: 2, repost: 3 });
  assert.deepEqual(DISTRIBUTION_STAGES.map((stage) => stage.quota), [20, 30, 50]);
  assert.deepEqual(DISTRIBUTION_STAGES.map((stage) => stage.triggerMinutes), [0, 20, 40]);
  assert.equal(INITIAL_TARGET_UNIQUE_USERS, 100);
  assert.equal(config.distribution.targetUniqueUsers, 100);
  assert.equal(config.hybrid.algorithmicRatio, 0.7);
  assert.equal(config.hybrid.chronologicalRatio, 0.3);
});

test('engagement point values are 1 like, 2 comments, 3 reposts', () => {
  assert.equal(ENGAGEMENT_POINTS.like, 1);
  assert.equal(ENGAGEMENT_POINTS.comment, 2);
  assert.equal(ENGAGEMENT_POINTS.repost, 3);
});

// 1-3. Initial post points start at 100 and decay linearly to zero at 60 minutes.
test('new post receives exactly 100 initial points', () => {
  assert.equal(remainingPoints(100, NOW, NOW, 60), 100);
});

test('initial points decay linearly over 60 minutes', () => {
  assert.equal(remainingPoints(100, NOW, NOW + 15 * MINUTE, 60), 75);
  assert.equal(remainingPoints(100, NOW, NOW + 30 * MINUTE, 60), 50);
  assert.equal(remainingPoints(100, NOW, NOW + 45 * MINUTE, 60), 25);
});

test('initial points are zero at and after 60 minutes', () => {
  assert.equal(remainingPoints(100, NOW, NOW + 60 * MINUTE, 60), 0);
  assert.equal(remainingPoints(100, NOW, NOW + 61 * MINUTE, 60), 0);
  assert.equal(remainingPoints(100, NOW, NOW + 600 * MINUTE, 60), 0);
});

// 4. Each engagement event carries its own timestamp; new events never revive old points.
test('each engagement event has an independent timestamp', () => {
  const postCreatedAt = NOW;
  const likeAt = NOW + 30 * MINUTE;
  const checkAt = NOW + 60 * MINUTE;

  assert.equal(remainingPoints(100, postCreatedAt, checkAt, 60), 0);
  assert.equal(remainingPoints(1, likeAt, checkAt, 60), 0.5);
});

test('like points decay: 1 -> 0.5 at 30 minutes -> 0 at 60 minutes', () => {
  assert.equal(remainingPoints(1, NOW, NOW, 60), 1);
  assert.equal(remainingPoints(1, NOW, NOW + 30 * MINUTE, 60), 0.5);
  assert.equal(remainingPoints(1, NOW, NOW + 60 * MINUTE, 60), 0);
});

test('comment points decay: 2 -> 1 at 30 minutes -> 0 at 60 minutes', () => {
  assert.equal(remainingPoints(2, NOW, NOW, 60), 2);
  assert.equal(remainingPoints(2, NOW, NOW + 30 * MINUTE, 60), 1);
  assert.equal(remainingPoints(2, NOW, NOW + 60 * MINUTE, 60), 0);
});

test('repost points decay: 3 -> 1.5 at 30 minutes -> 0 at 60 minutes', () => {
  assert.equal(remainingPoints(3, NOW, NOW, 60), 3);
  assert.equal(remainingPoints(3, NOW, NOW + 30 * MINUTE, 60), 1.5);
  assert.equal(remainingPoints(3, NOW, NOW + 60 * MINUTE, 60), 0);
});

test('new engagement after the boost expires creates new active points', () => {
  const boostExpiresAt = NOW + 60 * MINUTE;
  const newLikeAt = NOW + 70 * MINUTE;
  const checkAt = NOW + 80 * MINUTE;

  assert.equal(remainingPoints(100, NOW, checkAt, 60), 0);
  const active = remainingPoints(1, newLikeAt, checkAt, 60);
  assert.ok(active > 0);
  assert.ok(Math.abs(active - 5 / 6) < 1e-9);
});

test('decay factor clamps to [0, 1]', () => {
  assert.equal(decayFactor(NOW + 5 * MINUTE, NOW, 60), 1);
  assert.equal(decayFactor(NOW, NOW + 600 * MINUTE, 60), 0);
});

// 10. Non-followers can receive public posts through distribution / performance.
test('discovery eligibility: targeted distribution lets a non-follower receive a public post', () => {
  const ctx = makeCtx();
  const candidate = makeCandidate({ isDistributedToViewer: true });
  assert.equal(isDiscoveryEligible(candidate, ctx), true);
  assert.equal(isEligibleForViewer(candidate, ctx), true);
});

test('discovery eligibility: public post without distribution or engagement is not pushed', () => {
  const ctx = makeCtx();
  const candidate = makeCandidate({ totalDistributed: 20, activeBoostPoints: 75 });
  assert.equal(isDiscoveryEligible(candidate, ctx), false);
});

test('discovery eligibility: active engagement renews distribution after boost expiry', () => {
  const ctx = makeCtx();
  const candidate = makeCandidate({ activeBoostPoints: 0, activeEngagementPoints: 1 });
  assert.equal(isDiscoveryEligible(candidate, ctx), true);
});

test('discovery eligibility: saturated target on a small audience reaches every eligible user', () => {
  const ctx = makeCtx({ eligibleAudienceSize: 5 });
  const candidate = makeCandidate({ activeBoostPoints: 80, totalDistributed: 5 });
  assert.equal(isDiscoveryEligible(candidate, ctx), true);
});

// 11. Private content never reaches unauthorized users.
test('private account posts are never discovery-eligible', () => {
  const ctx = makeCtx();
  const candidate = makeCandidate({ authorIsPublic: false, isDistributedToViewer: true, activeEngagementPoints: 100 });
  assert.equal(isDiscoveryEligible(candidate, ctx), false);
  assert.equal(isEligibleForViewer(candidate, ctx), false);
});

test('private account posts remain visible to followers and the author', () => {
  const ctx = makeCtx();
  const follower = makeCandidate({ authorIsPublic: false, isFollowingAuthor: true });
  const author = makeCandidate({ authorIsPublic: false, isSelf: true });
  assert.equal(isEligibleForViewer(follower, ctx), true);
  assert.equal(isEligibleForViewer(author, ctx), true);
});

// 13/14. Negative feedback and deduplication.
test('hidden posts and blocked authors are excluded regardless of score', () => {
  const ctx = makeCtx();
  const hidden = makeCandidate({ isHidden: true, isDistributedToViewer: true, activeBoostPoints: 100 });
  const blocked = makeCandidate({ id: uuid(2), isBlocked: true, isDistributedToViewer: true, activeBoostPoints: 100 });
  assert.equal(isEligibleForViewer(hidden, ctx), false);
  assert.equal(isEligibleForViewer(blocked, ctx), false);
});

test('reported posts lose discovery eligibility at the suppression threshold', () => {
  const config = getFeedConfig();
  const threshold = config.ranking.reportSuppressionThreshold;
  const ctx = makeCtx();
  const under = makeCandidate({ openReports: threshold - 1, isDistributedToViewer: true });
  const atThreshold = makeCandidate({ openReports: threshold, isDistributedToViewer: true });
  assert.equal(isDiscoveryEligible(under, ctx), true);
  assert.equal(isDiscoveryEligible(atThreshold, ctx), false);
});

test('reports reduce ranking score through a bounded penalty', () => {
  const ctx = makeCtx();
  const clean = makeCandidate({ isFollowingAuthor: true });
  const reported = makeCandidate({ isFollowingAuthor: true, openReports: 2 });
  const cleanScore = scoreCandidate(clean, ctx);
  const reportedScore = scoreCandidate(reported, ctx);
  assert.ok(reportedScore.negativePenalty > 0);
  assert.ok(reportedScore.negativePenalty <= ctx.config.ranking.maxNegativePenalty);
  assert.ok(reportedScore.baseScore < cleanScore.baseScore);
});

test('previous exposures reduce score with a bounded penalty', () => {
  const ctx = makeCtx();
  const fresh = makeCandidate({ isFollowingAuthor: true });
  const seen = makeCandidate({ isFollowingAuthor: true, viewerExposures: 2 });
  const seenScore = scoreCandidate(seen, ctx);
  assert.ok(seenScore.exposurePenalty > 0);
  assert.ok(seenScore.exposurePenalty <= ctx.config.ranking.maxExposurePenalty);
  assert.ok(seenScore.baseScore < scoreCandidate(fresh, ctx).baseScore);
});

// 16/17. Expired points never contribute and active engagement raises ranking.
test('expired boost contributes zero boost score', () => {
  const ctx = makeCtx();
  const expired = makeCandidate({ activeBoostPoints: 0, createdAtMs: NOW - 90 * MINUTE });
  const breakdown = scoreCandidate(expired, ctx);
  assert.equal(breakdown.boost, 0);
});

test('active boost raises ranking over an identical post with no boost', () => {
  const ctx = makeCtx();
  const boosted = makeCandidate({ id: uuid(1), activeBoostPoints: 100, isDistributedToViewer: true });
  const plain = makeCandidate({ id: uuid(2), activeBoostPoints: 0, isDistributedToViewer: true });
  const ranked = rankCandidates(selectEligibleCandidates([plain, boosted], ctx), ctx);
  assert.equal(ranked[0].candidate.id, uuid(1));
  assert.ok(ranked[0].breakdown.boost > 0);
});

test('engagement increases ranking priority', () => {
  const ctx = makeCtx();
  const engaged = makeCandidate({ id: uuid(1), activeEngagementPoints: 20, isDistributedToViewer: true });
  const quiet = makeCandidate({ id: uuid(2), activeEngagementPoints: 0, isDistributedToViewer: true });
  const ranked = rankCandidates(selectEligibleCandidates([quiet, engaged], ctx), ctx);
  assert.equal(ranked[0].candidate.id, uuid(1));
});

test('signals are normalized into comparable [0,1] ranges', () => {
  const ctx = makeCtx();
  const breakdown = scoreCandidate(
    makeCandidate({ activeBoostPoints: 100, activeEngagementPoints: 1_000_000, recentEngagementPoints: 1_000_000 }),
    ctx,
  );
  for (const key of ['engagement', 'boost', 'freshness', 'interest', 'velocity'] as const) {
    assert.ok(breakdown[key] >= 0 && breakdown[key] <= 1, `${key} out of range: ${breakdown[key]}`);
  }
  assert.equal(normalizeSaturating(-5, 10), 0);
  assert.equal(normalizeSaturating(5, 0), 0);
  assert.equal(normalizeSaturating(10, 10), 0.5);
});

test('ranking weights are configurable through environment variables', () => {
  const previous = process.env.FEED_W_BOOST;
  process.env.FEED_W_BOOST = '0';
  try {
    const ctx = makeCtx();
    const boosted = scoreCandidate(makeCandidate({ activeBoostPoints: 100 }), ctx);
    const plain = scoreCandidate(makeCandidate({ activeBoostPoints: 0 }), ctx);
    assert.equal(boosted.boost, 1);
    assert.equal(boosted.baseScore, plain.baseScore);
  } finally {
    if (previous === undefined) delete process.env.FEED_W_BOOST;
    else process.env.FEED_W_BOOST = previous;
  }
});

test('hybrid ratio is configurable and normalized', () => {
  const previousA = process.env.FEED_ALGORITHMIC_RATIO;
  const previousC = process.env.FEED_CHRONOLOGICAL_RATIO;
  process.env.FEED_ALGORITHMIC_RATIO = '0.5';
  delete process.env.FEED_CHRONOLOGICAL_RATIO;
  try {
    const config = getFeedConfig();
    assert.equal(config.hybrid.algorithmicRatio, 0.5);
    assert.equal(config.hybrid.chronologicalRatio, 0.5);
  } finally {
    if (previousA === undefined) delete process.env.FEED_ALGORITHMIC_RATIO;
    else process.env.FEED_ALGORITHMIC_RATIO = previousA;
    if (previousC !== undefined) process.env.FEED_CHRONOLOGICAL_RATIO = previousC;
  }
});

test('ranking is deterministic regardless of input order', () => {
  const ctx = makeCtx();
  const a = makeCandidate({ id: uuid(1), authorId: AUTHOR, activeBoostPoints: 100, createdAtMs: NOW - MINUTE });
  const b = makeCandidate({ id: uuid(2), authorId: AUTHOR_B, activeEngagementPoints: 6, createdAtMs: NOW - 2 * MINUTE });
  const c = makeCandidate({ id: uuid(3), authorId: AUTHOR, activeEngagementPoints: 2, createdAtMs: NOW - 3 * MINUTE });

  const first = rankCandidates(selectEligibleCandidates([a, b, c], ctx), ctx).map((entry) => entry.candidate.id);
  const second = rankCandidates(selectEligibleCandidates([c, b, a], ctx), ctx).map((entry) => entry.candidate.id);
  assert.deepEqual(first, second);
});

test('creator diversity adjustment penalizes repeated authors', () => {
  const ctx = makeCtx();
  const a1 = makeCandidate({ id: uuid(1), authorId: AUTHOR, activeEngagementPoints: 4, isDistributedToViewer: true });
  const a2 = makeCandidate({ id: uuid(2), authorId: AUTHOR, activeEngagementPoints: 4, isDistributedToViewer: true });
  const b1 = makeCandidate({ id: uuid(3), authorId: AUTHOR_B, activeEngagementPoints: 3.5, isDistributedToViewer: true });
  const ranked = rankCandidates(selectEligibleCandidates([a1, a2, b1], ctx), ctx);
  assert.equal(ranked[0].candidate.authorId, AUTHOR);
  assert.equal(ranked[0].breakdown.diversityAdjustment, ctx.config.ranking.weights.diversity);
  // The second post from the same author gets a much smaller diversity bonus.
  const secondFromAuthor = ranked.find((entry) => entry.candidate.id === uuid(2));
  assert.ok(secondFromAuthor);
  assert.ok(secondFromAuthor.breakdown.diversityAdjustment < ranked[0].breakdown.diversityAdjustment);
});

test('hybrid slot schedule puts 3 chronological slots across a 10-item page', () => {
  const schedule = buildSlotSchedule(10, 7);
  assert.equal(schedule.length, 10);
  assert.equal(schedule.filter((slot) => slot === 'algorithmic').length, 7);
  assert.equal(schedule.filter((slot) => slot === 'chronological').length, 3);
  assert.deepEqual(
    schedule.map((slot, index) => (slot === 'chronological' ? index : -1)).filter((index) => index >= 0),
    [3, 6, 9],
  );
});

test('hybrid page mixes 70% ranked and 30% recent chronological content', () => {
  const ctx = makeCtx();
  const eligible = [];
  for (let i = 1; i <= 20; i += 1) {
    eligible.push({
      candidate: makeCandidate({
        id: uuid(i),
        authorId: uuid(100 + i),
        createdAtMs: NOW - i * 10 * MINUTE,
        isDistributedToViewer: true,
        activeBoostPoints: 100 - i * 4,
      }),
      source: 'discovery' as const,
    });
  }
  const ranked = rankCandidates(eligible, ctx);
  const page = composeHybridPage(ranked, eligible, ctx, 10);

  assert.equal(page.length, 10);
  assert.equal(page.filter((item) => item.slot === 'algorithmic').length, 7);
  assert.equal(page.filter((item) => item.slot === 'chronological').length, 3);
  assert.equal(new Set(page.map((item) => item.candidate.id)).size, 10);
  const chrono = page.filter((item) => item.slot === 'chronological').map((item) => item.candidate.createdAtMs);
  assert.deepEqual(chrono, [...chrono].sort((x, y) => y - x));
});

test('hybrid page never repeats a post and caps posts per creator', () => {
  const ctx = makeCtx();
  const eligible = [];
  for (let i = 1; i <= 8; i += 1) {
    eligible.push({
      candidate: makeCandidate({
        id: uuid(i),
        authorId: AUTHOR, // single creator
        createdAtMs: NOW - i * MINUTE,
        isDistributedToViewer: true,
        activeBoostPoints: 100,
      }),
      source: 'discovery' as const,
    });
  }
  const ranked = rankCandidates(eligible, ctx);
  const page = composeHybridPage(ranked, eligible, ctx, 10);
  assert.equal(page.length, ctx.config.ranking.maxPostsPerCreatorPerPage);
  assert.equal(new Set(page.map((item) => item.candidate.id)).size, page.length);
});

test('chronological slots fall back to ranked content when no recent posts exist', () => {
  const ctx = makeCtx();
  const eligible = [
    {
      candidate: makeCandidate({
        id: uuid(1),
        createdAtMs: NOW - 72 * 60 * MINUTE, // older than the chronological window
        isDistributedToViewer: true,
        activeBoostPoints: 50,
      }),
      source: 'discovery' as const,
    },
  ];
  const ranked = rankCandidates(eligible, ctx);
  const page = composeHybridPage(ranked, eligible, ctx, 3);
  assert.equal(page.length, 1);
  assert.equal(page[0].slot, 'algorithmic');
});

test('following feed includes only followed authors and respects creator caps', () => {
  const ctx = makeCtx();
  const eligible = [];
  for (let i = 1; i <= 5; i += 1) {
    eligible.push({
      candidate: makeCandidate({
        id: uuid(i),
        authorId: i <= 3 ? AUTHOR : AUTHOR_B,
        isFollowingAuthor: true,
        activeEngagementPoints: 10 - i,
      }),
      source: 'following' as const,
    });
  }
  const ranked = rankCandidates(eligible, ctx);
  const page = composeFollowingPage(ranked, ctx.config, 10);
  assert.equal(page.length, 4);
  assert.equal(page.filter((item) => item.candidate.authorId === AUTHOR).length, 2);
  assert.ok(page.every((item) => item.source === 'following'));
});

test('interest matching uses follows and weighted interactions', () => {
  const profile = buildInterestProfile(
    [
      { author_id: AUTHOR, topic: null, weight: 2 },
      { author_id: AUTHOR_B, topic: null, weight: 0 },
      { author_id: null, topic: 'Technology', weight: 3 },
    ],
    [AUTHOR_B],
  );
  assert.equal(profile.authors[AUTHOR], 2);
  assert.equal(profile.authors[AUTHOR_B], 1);
  assert.equal(profile.topics.Technology, 3);
});

test('a single like is a weak interest signal, repeated signals grow sublinearly', () => {
  const config = getFeedConfig();
  const oneInteraction = buildInterestProfile([{ author_id: AUTHOR, topic: null, weight: 1 }], []);
  const manyInteractions = buildInterestProfile([{ author_id: AUTHOR, topic: null, weight: 9 }], []);

  const oneScore = scoreCandidate(makeCandidate({ authorId: AUTHOR, isDistributedToViewer: true }), makeCtx({ config, interest: oneInteraction }));
  const manyScore = scoreCandidate(makeCandidate({ authorId: AUTHOR, isDistributedToViewer: true }), makeCtx({ config, interest: manyInteractions }));
  assert.ok(oneScore.interest > 0 && oneScore.interest < 0.3);
  assert.ok(manyScore.interest > oneScore.interest);
  assert.ok(manyScore.interest < 1);
});

test('topic affinity boosts related content in discovery', () => {
  const ctx = makeCtx({
    interest: buildInterestProfile([{ author_id: null, topic: 'Technology', weight: 6 }], []),
  });
  const tech = makeCandidate({ id: uuid(1), authorId: AUTHOR, topic: 'Technology', isDistributedToViewer: true });
  const unrelated = makeCandidate({ id: uuid(2), authorId: AUTHOR_B, topic: 'Sports', isDistributedToViewer: true });
  const ranked = rankCandidates(selectEligibleCandidates([unrelated, tech], ctx), ctx);
  assert.equal(ranked[0].candidate.id, uuid(1));
});

test('cursor round-trips and rejects tampered values', () => {
  const state = { seen: [uuid(1), uuid(2)], authors: { [AUTHOR]: 2 } };
  const encoded = encodeFeedCursor(state);
  const decoded = decodeFeedCursor(encoded);
  assert.deepEqual(decoded.seen, state.seen);
  assert.deepEqual(decoded.authors, state.authors);

  assert.deepEqual(decodeFeedCursor('not-a-cursor'), { seen: [], authors: {} });
  assert.deepEqual(decodeFeedCursor(null), { seen: [], authors: {} });
  const tampered = Buffer.from(JSON.stringify({ v: 1, s: ['bad-id', uuid(3)], a: { nope: 5 } })).toString('base64url');
  assert.deepEqual(decodeFeedCursor(tampered), { seen: [uuid(3)], authors: {} });
});

test('cursor advancement prevents duplicate feed entries across pages', () => {
  let state = { seen: [] as string[], authors: {} as Record<string, number> };
  state = advanceCursor(state, [uuid(1), uuid(2)], [AUTHOR, AUTHOR_B]);
  state = advanceCursor(state, [uuid(2), uuid(3)], [AUTHOR_B, AUTHOR]);
  assert.equal(state.seen.filter((id) => id === uuid(2)).length, 1);
  assert.deepEqual(state.seen, [uuid(1), uuid(2), uuid(3)]);
  assert.equal(state.authors[AUTHOR], 2);
  assert.equal(state.authors[AUTHOR_B], 2);
});

test('rate limiter blocks bursts and recovers after the window', () => {
  resetRateLimits();
  const base = 1_000_000;
  assert.equal(checkRateLimit('test:key', 2, 60_000, base).allowed, true);
  assert.equal(checkRateLimit('test:key', 2, 60_000, base + 1).allowed, true);
  const blocked = checkRateLimit('test:key', 2, 60_000, base + 2);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  assert.equal(checkRateLimit('test:key', 2, 60_000, base + 60_001).allowed, true);
  resetRateLimits();
});

test('validation helpers enforce topic, comment, uuid and page limits', () => {
  assert.equal(normalizeTopic('Technology'), 'Technology');
  assert.equal(normalizeTopic('technology'), 'Technology');
  assert.equal(normalizeTopic('<script>'), null);
  assert.equal(normalizeTopic('x'.repeat(41)), null);
  assert.deepEqual(validateCommentContent('  hello  ', 1000), { ok: true, content: 'hello' });
  assert.equal(validateCommentContent('   ', 1000).ok, false);
  assert.equal(validateCommentContent('x'.repeat(1001), 1000).ok, false);
  assert.equal(isValidUuid(uuid(1)), true);
  assert.equal(isValidUuid('1; drop table posts'), false);
  assert.equal(clampPageSize('50', 10, 20), 20);
  assert.equal(clampPageSize('abc', 10, 20), 10);
  assert.equal(VALID_TOPICS.includes('Technology'), true);
});

test('eligible audience is filtered before ranking', () => {
  const ctx = makeCtx({ eligibleAudienceSize: 10 });
  const visible = makeCandidate({ id: uuid(1), isFollowingAuthor: true });
  const blocked = makeCandidate({ id: uuid(2), isBlocked: true });
  const discovery = makeCandidate({ id: uuid(3), isDistributedToViewer: true });
  const hidden = makeCandidate({ id: uuid(4), isHidden: true });
  const selected = selectEligibleCandidates([visible, blocked, discovery, hidden], ctx);
  assert.deepEqual(selected.map((entry) => entry.candidate.id).sort(), [uuid(1), uuid(3)].sort());
  assert.equal(selected.find((entry) => entry.candidate.id === uuid(1))?.source, 'following');
  assert.equal(selected.find((entry) => entry.candidate.id === uuid(3))?.source, 'discovery');
});
