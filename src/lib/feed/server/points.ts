import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getFeedConfig, type EngagementEventType } from '../config';

export type SupabaseAdmin = ReturnType<typeof getSupabaseAdmin>;

export type AwardFailureReason = 'self_engagement' | 'duplicate' | 'post_unavailable';

export interface AwardResult {
  awarded: boolean;
  points: number;
  reason?: AwardFailureReason;
}

const UNIQUE_VIOLATION = '23505';

/**
 * Awards the 100-point initial boost. user_id is the author and created_at is
 * the database server timestamp (never client supplied).
 */
export async function awardPostCreatedPoints(
  admin: SupabaseAdmin,
  postId: string,
  authorId: string,
): Promise<AwardResult> {
  const config = getFeedConfig();
  const { data, error } = await admin
    .from('feed_point_events')
    .insert({
      post_id: postId,
      user_id: authorId,
      event_type: 'post_created',
      original_points: config.initialBoostPoints,
      validity_minutes: config.initialBoostMinutes,
      validation_status: 'valid',
      source_id: postId,
    })
    .select('id');

  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { awarded: false, points: 0, reason: 'duplicate' };
    throw error;
  }

  return { awarded: (data?.length ?? 0) > 0, points: config.initialBoostPoints };
}

/**
 * Awards an engagement point event once per (post, actor, event type).
 * The unique constraint on feed_point_events makes concurrent duplicate
 * requests resolve to a single reward.
 */
export async function awardEngagementPoints(
  admin: SupabaseAdmin,
  params: {
    postId: string;
    actorId: string;
    authorId: string;
    eventType: EngagementEventType;
    sourceId: string;
  },
): Promise<AwardResult> {
  if (params.actorId === params.authorId) {
    return { awarded: false, points: 0, reason: 'self_engagement' };
  }

  const config = getFeedConfig();
  const points = config.engagementPoints[params.eventType];

  const { data, error } = await admin
    .from('feed_point_events')
    .insert({
      post_id: params.postId,
      user_id: params.actorId,
      event_type: params.eventType,
      original_points: points,
      validity_minutes: config.pointValidityMinutes,
      validation_status: 'valid',
      source_id: params.sourceId,
    })
    .select('id');

  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { awarded: false, points: 0, reason: 'duplicate' };
    throw error;
  }

  return { awarded: (data?.length ?? 0) > 0, points };
}

/** Marks a comment reward as invalid after the underlying comment is removed. */
export async function invalidateCommentPoints(
  admin: SupabaseAdmin,
  params: { postId: string; actorId: string },
): Promise<void> {
  const { error } = await admin
    .from('feed_point_events')
    .update({ validation_status: 'invalidated' })
    .eq('post_id', params.postId)
    .eq('user_id', params.actorId)
    .eq('event_type', 'comment');
  if (error) throw error;
}
