import { getSupabaseAdmin } from '@/lib/supabase/server-client';

export interface PostFeedAnalytics {
  postId: string;
  createdAt: string;
  impressions: number;
  uniqueReach: number;
  totalReach: number;
  distributionReach: number;
  likes: number;
  comments: number;
  uniqueCommenters: number;
  reposts: number;
  engagementRate: number;
  discoveryReach: number;
  followerReach: number;
  nonFollowerReach: number;
  distributionStage: number;
  activeBoostPoints: number;
  activeEngagementPoints: number;
  activeDistributionScore: number;
}

/**
 * Internal evaluation metrics for a single post. Kept out of the public UI.
 * Impressions are counted as daily unique viewer impressions.
 */
export async function getPostFeedAnalytics(postId: string): Promise<PostFeedAnalytics | null> {
  const admin = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  const { data: post, error: postError } = await admin
    .from('posts')
    .select('id, author_id, user_id, created_at')
    .eq('id', postId)
    .maybeSingle();
  if (postError) throw postError;
  if (!post) return null;

  const authorId: string = post.author_id || post.user_id;

  const [signalsRes, exposuresRes, distributionsRes, likesRes, commentsRes, repostsRes] = await Promise.all([
    admin.rpc('feed_post_signals', { p_post_ids: [postId], p_viewer: null, p_now: nowIso }),
    admin.from('feed_exposures').select('viewer_id, source').eq('post_id', postId).limit(10000),
    admin.from('feed_distributions').select('recipient_id, stage').eq('post_id', postId).limit(10000),
    admin.from('likes').select('profile_id').eq('post_id', postId).limit(10000),
    admin.from('comments').select('author_id').eq('post_id', postId).eq('is_deleted', false).limit(10000),
    admin.from('reposts').select('user_id').eq('post_id', postId).limit(10000),
  ]);

  if (signalsRes.error) throw signalsRes.error;

  const signal = (signalsRes.data ?? [])[0] as Record<string, unknown> | undefined;
  const exposures = exposuresRes.data ?? [];
  const distributions = distributionsRes.data ?? [];

  const exposedViewers = new Set<string>();
  const discoveryViewers = new Set<string>();
  for (const row of exposures) {
    if (row.viewer_id) exposedViewers.add(row.viewer_id);
    if (row.source === 'discovery' && row.viewer_id) discoveryViewers.add(row.viewer_id);
  }

  const distributedRecipients = new Set<string>();
  let distributionStage = 0;
  for (const row of distributions) {
    if (row.recipient_id) distributedRecipients.add(row.recipient_id);
    if (Number(row.stage) > distributionStage) distributionStage = Number(row.stage);
  }

  const exposedViewerIds = Array.from(exposedViewers);
  let followerViewers = new Set<string>();
  if (exposedViewerIds.length > 0 && authorId) {
    const { data: followRows } = await admin
      .from('follows')
      .select('follower_id')
      .eq('following_id', authorId)
      .in('follower_id', exposedViewerIds.slice(0, 1000))
      .limit(1000);
    followerViewers = new Set((followRows ?? []).map((row: any) => row.follower_id));
  }

  let followerReach = 0;
  let nonFollowerReach = 0;
  for (const viewerId of exposedViewers) {
    if (followerViewers.has(viewerId)) followerReach += 1;
    else if (viewerId !== authorId) nonFollowerReach += 1;
  }

  const uniqueCommenters = new Set((commentsRes.data ?? []).map((row: any) => row.author_id)).size;
  const likes = (likesRes.data ?? []).length;
  const comments = (commentsRes.data ?? []).length;
  const reposts = (repostsRes.data ?? []).length;

  const totalReach = new Set<string>([...distributedRecipients, ...exposedViewers]).size;
  const uniqueReach = exposedViewers.size;
  const engagementRate = uniqueReach > 0 ? (likes + comments + reposts) / uniqueReach : 0;

  const activeBoostPoints = Number(signal?.active_boost_points ?? 0);
  const activeEngagementPoints = Number(signal?.active_engagement_points ?? 0);

  return {
    postId,
    createdAt: post.created_at,
    impressions: exposures.length,
    uniqueReach,
    totalReach,
    distributionReach: distributedRecipients.size,
    likes,
    comments,
    uniqueCommenters,
    reposts,
    engagementRate: Number(engagementRate.toFixed(4)),
    discoveryReach: discoveryViewers.size,
    followerReach,
    nonFollowerReach,
    distributionStage,
    activeBoostPoints,
    activeEngagementPoints,
    activeDistributionScore: Number((activeBoostPoints + activeEngagementPoints).toFixed(4)),
  };
}
