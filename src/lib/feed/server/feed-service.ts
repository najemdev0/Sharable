import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getFeedConfig } from '../config';
import { advanceCursor, decodeFeedCursor, encodeFeedCursor } from '../cursor';
import { buildInterestProfile } from '../interest';
import {
  composeFollowingPage,
  composeHybridPage,
  rankCandidates,
  selectEligibleCandidates,
  type FeedCandidate,
  type FeedViewerContext,
} from '../ranking';
import { isValidUuid } from '../validation';
import { runPendingInitialDistribution } from './distribution';

export type FeedMode = 'hybrid' | 'following';

export interface FeedPageParams {
  viewerId: string;
  mode: FeedMode;
  cursor?: string | null;
  pageSize: number;
}

export interface FeedPageMeta {
  mode: FeedMode;
  pageSize: number;
  candidates: number;
  eligible: number;
  returned: number;
  algorithmicRatio: number;
  chronologicalRatio: number;
}

export interface FeedPageResult {
  posts: Array<Record<string, unknown>>;
  nextCursor: string | null;
  meta: FeedPageMeta;
}

type SignalRow = {
  post_id: string;
  active_boost_points: number | string;
  active_engagement_points: number | string;
  recent_engagement_points: number | string;
  unique_likes: number | string;
  unique_commenters: number | string;
  unique_reposters: number | string;
  last_engagement_at: string | null;
  total_distributed: number | string;
  distributed_to_viewer: boolean;
  viewer_hidden: boolean;
  viewer_exposures: number | string;
  open_reports: number | string;
};

const POST_SELECT = [
  'id',
  'author_id',
  'user_id',
  'content',
  'title',
  'topic',
  'media_url',
  'media_type',
  'media_urls',
  'media_types',
  'image_url',
  'likes_count',
  'comments_count',
  'location_name',
  'location_latitude',
  'location_longitude',
  'created_at',
  'is_archived',
  'community_id',
  'slug',
  'post_number',
  'author:profiles!posts_author_id_fkey(id, full_name, avatar_url, username, post_display_mode, is_public)',
].join(', ');

function inferMediaType(url: string): string {
  if (/\.(mp4|webm|mov|avi|mkv)$/i.test(url) || url.includes('video')) return 'video';
  if (/\.(mp3|wav|ogg|aac|flac|m4a)$/i.test(url) || url.includes('audio')) return 'audio';
  return 'image';
}

export async function getFeedPage(params: FeedPageParams): Promise<FeedPageResult> {
  const { viewerId, mode, pageSize } = params;
  if (!isValidUuid(viewerId)) throw new Error('Invalid viewer id');
  const algorithmEnabled = process.env.FEED_ALGORITHM_ENABLED === 'true';

  const admin = getSupabaseAdmin();
  const config = getFeedConfig();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cursorState = decodeFeedCursor(params.cursor);
  const seen = new Set(cursorState.seen);

  // Advance any due initial-distribution stages (stages 2/3 at +20/+40 minutes).
  if (algorithmEnabled) {
    try {
      await runPendingInitialDistribution(admin, nowMs, 3);
    } catch (error) {
      console.error('[feed] pending distribution advance failed:', error);
    }
  }

  const [followsRes, blocksRes, interestRes, profileCountRes] = await Promise.all([
    admin.from('follows').select('following_id').eq('follower_id', viewerId).limit(5000),
    admin
      .from('user_blocks')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`)
      .limit(5000),
    algorithmEnabled
      ? admin.rpc('feed_user_interest_signals', { p_viewer: viewerId, p_now: nowIso })
      : Promise.resolve({ data: [], error: null }),
    algorithmEnabled
      ? admin.from('profiles').select('id', { count: 'exact', head: true })
      : Promise.resolve({ count: 0, error: null }),
  ]);

  if (followsRes.error) throw followsRes.error;
  if (blocksRes.error) throw blocksRes.error;
  if (interestRes.error) throw interestRes.error;

  const followingSet = new Set<string>(
    (followsRes.data ?? []).map((row: any) => row.following_id).filter(Boolean),
  );

  const blockedIds = new Set<string>();
  for (const row of blocksRes.data ?? []) {
    if (row.blocker_id === viewerId) blockedIds.add(row.blocked_id);
    else if (row.blocked_id === viewerId) blockedIds.add(row.blocker_id);
  }

  const interest = buildInterestProfile(interestRes.data ?? [], followingSet);
  const eligibleAudienceSize = Math.max(0, (profileCountRes.count ?? 0) - 1);

  // 1. Candidate pool
  const maxAgeDays = mode === 'following' ? config.following.maxAgeDays : config.maxAgeDays;
  let query = admin
    .from('posts')
    .select(POST_SELECT)
    .eq('is_archived', false)
    .gte('created_at', new Date(nowMs - maxAgeDays * 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(config.candidatePoolLimit);

  if (mode === 'following') {
    const authorIds = [viewerId, ...Array.from(followingSet).slice(0, 500)];
    query = query.in('author_id', authorIds);
  }

  const { data: postRows, error: postsError } = (await query) as { data: any[] | null; error: any };
  if (postsError) throw postsError;

  const rows = (postRows ?? []).filter((row: any) => row && !seen.has(row.id));
  if (rows.length === 0) {
    return {
      posts: [],
      nextCursor: null,
      meta: {
        mode,
        pageSize,
        candidates: 0,
        eligible: 0,
        returned: 0,
        algorithmicRatio: algorithmEnabled ? config.hybrid.algorithmicRatio : 0,
        chronologicalRatio: algorithmEnabled ? config.hybrid.chronologicalRatio : 1,
      },
    };
  }

  // 2. Active (decayed) point signals + viewer-specific signals in one RPC
  const ids: string[] = rows.map((row: any) => row.id);
  const { data: signalRows, error: signalsError } = await admin.rpc('feed_post_signals', {
    p_post_ids: ids,
    p_viewer: viewerId,
    p_now: nowIso,
  });
  if (signalsError) throw signalsError;

  const signalByPost = new Map<string, SignalRow>();
  for (const signal of (signalRows ?? []) as SignalRow[]) {
    signalByPost.set(signal.post_id, signal);
  }

  // 3. Build normalized candidates
  const candidates: FeedCandidate[] = [];
  const postById = new Map<string, { row: any; author: any; signal: SignalRow | undefined }>();

  for (const row of rows) {
    const author = Array.isArray(row.author) ? row.author[0] : row.author;
    if (!author?.id) continue;
    const signal = signalByPost.get(row.id);
    const authorId: string = author.id;

    candidates.push({
      id: row.id,
      authorId,
      authorIsPublic: author.is_public !== false,
      topic: row.topic ?? null,
      createdAtMs: new Date(row.created_at).getTime(),
      isFollowingAuthor: authorId !== viewerId && followingSet.has(authorId),
      isSelf: authorId === viewerId,
      isHidden: Boolean(signal?.viewer_hidden),
      isBlocked: blockedIds.has(authorId),
      isArchived: Boolean(row.is_archived),
      isDistributedToViewer: Boolean(signal?.distributed_to_viewer),
      activeBoostPoints: Number(signal?.active_boost_points ?? 0),
      activeEngagementPoints: Number(signal?.active_engagement_points ?? 0),
      recentEngagementPoints: Number(signal?.recent_engagement_points ?? 0),
      uniqueLikes: Number(signal?.unique_likes ?? 0),
      uniqueCommenters: Number(signal?.unique_commenters ?? 0),
      uniqueReposters: Number(signal?.unique_reposters ?? 0),
      lastEngagementAtMs: signal?.last_engagement_at ? new Date(signal.last_engagement_at).getTime() : null,
      totalDistributed: Number(signal?.total_distributed ?? 0),
      viewerExposures: Number(signal?.viewer_exposures ?? 0),
      openReports: Number(signal?.open_reports ?? 0),
    });

    postById.set(row.id, { row, author, signal });
  }

  const ctx: FeedViewerContext = {
    nowMs,
    config,
    interest,
    eligibleAudienceSize,
    initialAuthorCounts: cursorState.authors,
  };

  const eligible = algorithmEnabled
    ? selectEligibleCandidates(candidates, ctx)
    : candidates
        .filter((candidate) =>
          !candidate.isArchived && !candidate.isHidden && !candidate.isBlocked &&
          (candidate.authorIsPublic || candidate.isSelf || candidate.isFollowingAuthor),
        )
        .map((candidate) => ({
          candidate,
          source: candidate.isSelf || candidate.isFollowingAuthor ? 'following' as const : 'discovery' as const,
        }));
  const sortedEligible = [...eligible].sort((a, b) => {
    if (b.candidate.createdAtMs !== a.candidate.createdAtMs) return b.candidate.createdAtMs - a.candidate.createdAtMs;
    return a.candidate.id.localeCompare(b.candidate.id);
  });
  const zeroBreakdown = {
    engagement: 0, boost: 0, freshness: 0, interest: 0, velocity: 0,
    negativePenalty: 0, exposurePenalty: 0, diversityAdjustment: 0, baseScore: 0, finalScore: 0,
  };
  const items = algorithmEnabled
    ? (() => {
        const ranked = rankCandidates(eligible, ctx);
        return mode === 'following'
          ? composeFollowingPage(ranked, config, pageSize)
          : composeHybridPage(ranked, eligible, ctx, pageSize);
      })()
    : sortedEligible.slice(0, pageSize).map((entry) => ({
        candidate: entry.candidate,
        source: entry.source,
        slot: 'chronological' as const,
        breakdown: zeroBreakdown,
      }));

  // 5. Record exposures for served posts (daily unique impressions)
  if (algorithmEnabled && items.length > 0) {
    const exposedOn = new Date(nowMs).toISOString().slice(0, 10);
    const exposureRows = items.map((item) => ({
      post_id: item.candidate.id,
      viewer_id: viewerId,
      source: item.slot === 'chronological' ? 'chronological' : item.source === 'following' ? 'following' : 'discovery',
      exposed_on: exposedOn,
    }));
    const { error: exposureError } = await admin
      .from('feed_exposures')
      .upsert(exposureRows, { onConflict: 'post_id,viewer_id,exposed_on', ignoreDuplicates: true });
    if (exposureError) console.error('[feed] exposure tracking failed:', exposureError);
  }

  // 6. Shape response for the feed UI
  const posts = items.map((item) => {
    const entry = postById.get(item.candidate.id);
    const row = entry?.row ?? {};
    const author = entry?.author ?? {};
    const signal = entry?.signal;

    const urls: string[] = row.media_urls || (row.media_url ? [row.media_url] : []);
    const types: string[] = row.media_types || (row.media_type ? [row.media_type] : urls.map(inferMediaType));

    const { author: _embeddedAuthor, ...rest } = row;

    return {
      ...rest,
      media_urls: urls,
      media_types: types,
      reposts_count: Number(signal?.unique_reposters ?? 0),
      user: {
        id: author.id,
        full_name: author.full_name,
        avatar_url: author.avatar_url,
        username: author.username,
        post_display_mode: author.post_display_mode,
      },
      feed: {
        source: item.source,
        slot: item.slot,
        score: Number(item.breakdown.finalScore.toFixed(4)),
        breakdown: item.breakdown,
      },
    };
  });

  let nextCursor: string | null = null;
  if (items.length >= pageSize) {
    const advanced = advanceCursor(
      cursorState,
      items.map((item) => item.candidate.id),
      items.map((item) => item.candidate.authorId),
    );
    nextCursor = encodeFeedCursor(advanced);
  }

  return {
    posts,
    nextCursor,
    meta: {
      mode,
      pageSize,
      candidates: candidates.length,
      eligible: eligible.length,
      returned: posts.length,
      algorithmicRatio: algorithmEnabled ? config.hybrid.algorithmicRatio : 0,
      chronologicalRatio: algorithmEnabled ? config.hybrid.chronologicalRatio : 1,
    },
  };
}
