import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getFeedConfig } from '@/lib/feed/config';
import { checkRateLimit } from '@/lib/feed/rate-limit';
import { loadAccessiblePost } from '@/lib/feed/server/access';
import { awardEngagementPoints } from '@/lib/feed/server/points';
import { jsonError, notifyUser } from '@/lib/feed/server/repost-service';
import { isValidUuid } from '@/lib/feed/validation';

const UNIQUE_VIOLATION = '23505';

async function syncLikeCount(postId: string): Promise<number> {
  const admin = getSupabaseAdmin();
  const { count } = await admin
    .from('likes')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId);
  const likesCount = count ?? 0;
  await admin.from('posts').update({ likes_count: likesCount }).eq('id', postId);
  return likesCount;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  const config = getFeedConfig();
  const limit = checkRateLimit(`like:${viewerId}`, config.antiAbuse.likePerMinute, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Slow down.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  try {
    const admin = getSupabaseAdmin();
    const access = await loadAccessiblePost(admin, postId, viewerId);
    if (!access.ok) return jsonError(access.error, access.status);

    const { data: existing } = await admin
      .from('likes')
      .select('id')
      .eq('profile_id', viewerId)
      .eq('post_id', postId)
      .maybeSingle();

    let awarded = false;

    if (!existing) {
      const { data: like, error } = await admin
        .from('likes')
        .insert({ profile_id: viewerId, post_id: postId })
        .select('id')
        .single();

      if (error && error.code !== UNIQUE_VIOLATION) throw error;

      if (like) {
        const award = await awardEngagementPoints(admin, {
          postId,
          actorId: viewerId,
          authorId: access.post.authorId,
          eventType: 'like',
          sourceId: like.id,
        });
        awarded = award.awarded;
        await notifyUser(admin, {
          userId: access.post.authorId,
          actorId: viewerId,
          type: 'like',
          postId,
        });
      }
    }

    const likesCount = await syncLikeCount(postId);
    return NextResponse.json({ liked: true, likesCount, awarded });
  } catch (error) {
    console.error('[posts/like] error:', error);
    return jsonError('Failed to like post', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const { data: post } = await admin.from('posts').select('id').eq('id', postId).maybeSingle();
    if (!post) return jsonError('Post not found', 404);

    const { error } = await admin
      .from('likes')
      .delete()
      .eq('profile_id', viewerId)
      .eq('post_id', postId);
    if (error) throw error;

    // Point events are intentionally kept: a like can only ever reward once.
    const likesCount = await syncLikeCount(postId);
    return NextResponse.json({ liked: false, likesCount });
  } catch (error) {
    console.error('[posts/like] unlike error:', error);
    return jsonError('Failed to unlike post', 500);
  }
}
