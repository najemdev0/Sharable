export type EngagementEventType = 'like' | 'comment' | 'repost';

export interface FeedRankingWeights {
  engagement: number;
  boost: number;
  freshness: number;
  interest: number;
  velocity: number;
  diversity: number;
}

export interface FeedRankingConfig {
  weights: FeedRankingWeights;
  engagementScale: number;
  velocityScale: number;
  freshnessHalfLifeHours: number;
  interestScale: number;
  interestTopicWeight: number;
  negativeReportPenalty: number;
  maxNegativePenalty: number;
  reportSuppressionThreshold: number;
  exposurePenaltyPerImpression: number;
  maxExposurePenalty: number;
  maxPostsPerCreatorPerPage: number;
}

export interface FeedConfig {
  initialBoostPoints: number;
  initialBoostMinutes: number;
  pointValidityMinutes: number;
  engagementPoints: Record<EngagementEventType, number>;
  distribution: {
    stages: ReadonlyArray<{ stage: 1 | 2 | 3; quota: number; triggerMinutes: number }>;
    targetUniqueUsers: number;
    recentLoadWindowDays: number;
  };
  hybrid: {
    algorithmicRatio: number;
    chronologicalRatio: number;
  };
  following: {
    maxAgeDays: number;
  };
  candidatePoolLimit: number;
  maxAgeDays: number;
  chronologicalWindowHours: number;
  defaultPageSize: number;
  maxPageSize: number;
  ranking: FeedRankingConfig;
  antiAbuse: {
    commentMaxLength: number;
    reportReasonMaxLength: number;
    likePerMinute: number;
    commentPerMinute: number;
    repostPerMinute: number;
    postPerHour: number;
  };
}

// The selected algorithm configuration. Individual values can be tuned via
// environment variables without touching application code.
export const DEFAULT_INITIAL_BOOST_POINTS = 100;
export const DEFAULT_INITIAL_BOOST_MINUTES = 60;
export const DEFAULT_POINT_VALIDITY_MINUTES = 60;
export const ENGAGEMENT_POINTS: Record<EngagementEventType, number> = {
  like: 1,
  comment: 2,
  repost: 3,
};

// Stage 1 at publish, stage 2 after 20 minutes, stage 3 after 40 minutes.
// Quotas sum to the 100-user initial target (20 + 30 + 50).
export const DISTRIBUTION_STAGES: ReadonlyArray<{ stage: 1 | 2 | 3; quota: number; triggerMinutes: number }> = [
  { stage: 1, quota: 20, triggerMinutes: 0 },
  { stage: 2, quota: 30, triggerMinutes: 20 },
  { stage: 3, quota: 50, triggerMinutes: 40 },
];
export const INITIAL_TARGET_UNIQUE_USERS = DISTRIBUTION_STAGES.reduce((sum, stage) => sum + stage.quota, 0);

export const VALID_TOPICS = [
  'News',
  'Politics',
  'Games',
  'Football',
  'Cricket',
  'Memes',
  'Rumour',
  'Entertainment',
  'Sports',
  'Technology',
] as const;

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveHybridRatios(): { algorithmicRatio: number; chronologicalRatio: number } {
  const hasAlgorithmic = process.env.FEED_ALGORITHMIC_RATIO !== undefined && process.env.FEED_ALGORITHMIC_RATIO !== '';
  const hasChronological = process.env.FEED_CHRONOLOGICAL_RATIO !== undefined && process.env.FEED_CHRONOLOGICAL_RATIO !== '';

  let algorithmic = hasAlgorithmic ? clamp(envNumber('FEED_ALGORITHMIC_RATIO', 0.7), 0, 1) : 0.7;
  let chronological = hasChronological ? clamp(envNumber('FEED_CHRONOLOGICAL_RATIO', 0.3), 0, 1) : 1 - algorithmic;

  if (hasAlgorithmic && !hasChronological) {
    chronological = 1 - algorithmic;
  } else if (!hasAlgorithmic && hasChronological) {
    algorithmic = 1 - chronological;
  }

  const total = algorithmic + chronological;
  if (total <= 0) {
    return { algorithmicRatio: 0.7, chronologicalRatio: 0.3 };
  }
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    algorithmicRatio: round(algorithmic / total),
    chronologicalRatio: round(chronological / total),
  };
}

export function getFeedConfig(): FeedConfig {
  const hybrid = resolveHybridRatios();
  return {
    initialBoostPoints: DEFAULT_INITIAL_BOOST_POINTS,
    initialBoostMinutes: DEFAULT_INITIAL_BOOST_MINUTES,
    pointValidityMinutes: DEFAULT_POINT_VALIDITY_MINUTES,
    engagementPoints: { ...ENGAGEMENT_POINTS },
    distribution: {
      stages: DISTRIBUTION_STAGES,
      targetUniqueUsers: INITIAL_TARGET_UNIQUE_USERS,
      recentLoadWindowDays: envNumber('FEED_DISTRIBUTION_LOAD_WINDOW_DAYS', 7),
    },
    hybrid,
    following: {
      maxAgeDays: envNumber('FEED_FOLLOWING_MAX_AGE_DAYS', 30),
    },
    candidatePoolLimit: Math.round(envNumber('FEED_CANDIDATE_POOL_LIMIT', 300)),
    maxAgeDays: envNumber('FEED_MAX_AGE_DAYS', 14),
    chronologicalWindowHours: envNumber('FEED_CHRONOLOGICAL_WINDOW_HOURS', 48),
    defaultPageSize: 10,
    maxPageSize: 20,
    ranking: {
      weights: {
        engagement: envNumber('FEED_W_ENGAGEMENT', 1.0),
        boost: envNumber('FEED_W_BOOST', 1.0),
        freshness: envNumber('FEED_W_FRESHNESS', 0.5),
        interest: envNumber('FEED_W_INTEREST', 0.5),
        velocity: envNumber('FEED_W_VELOCITY', 0.15),
        diversity: envNumber('FEED_W_DIVERSITY', 0.08),
      },
      engagementScale: envNumber('FEED_ENGAGEMENT_SCALE', 20),
      velocityScale: envNumber('FEED_VELOCITY_SCALE', 4),
      freshnessHalfLifeHours: envNumber('FEED_FRESHNESS_HALF_LIFE_HOURS', 6),
      interestScale: envNumber('FEED_INTEREST_SCALE', 4),
      interestTopicWeight: envNumber('FEED_INTEREST_TOPIC_WEIGHT', 0.6),
      negativeReportPenalty: envNumber('FEED_REPORT_PENALTY', 0.15),
      maxNegativePenalty: envNumber('FEED_MAX_NEGATIVE_PENALTY', 0.5),
      reportSuppressionThreshold: Math.round(envNumber('FEED_REPORT_SUPPRESSION_THRESHOLD', 3)),
      exposurePenaltyPerImpression: envNumber('FEED_EXPOSURE_PENALTY', 0.15),
      maxExposurePenalty: envNumber('FEED_MAX_EXPOSURE_PENALTY', 0.45),
      maxPostsPerCreatorPerPage: Math.round(envNumber('FEED_MAX_POSTS_PER_CREATOR', 2)),
    },
    antiAbuse: {
      commentMaxLength: 1000,
      reportReasonMaxLength: 200,
      likePerMinute: Math.round(envNumber('FEED_LIKE_RATE_LIMIT_PER_MINUTE', 30)),
      commentPerMinute: Math.round(envNumber('FEED_COMMENT_RATE_LIMIT_PER_MINUTE', 10)),
      repostPerMinute: Math.round(envNumber('FEED_REPOST_RATE_LIMIT_PER_MINUTE', 10)),
      postPerHour: Math.round(envNumber('FEED_POST_RATE_LIMIT_PER_HOUR', 20)),
    },
  };
}
