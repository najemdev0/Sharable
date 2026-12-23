import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getFeedConfig } from '@/lib/feed/config';
import { checkRateLimit } from '@/lib/feed/rate-limit';
import { loadAccessiblePost } from '@/lib/feed/server/access';
import { addRepost, countPostReposts, jsonError, removeRepost } from '@/lib/feed/server/repost-service';
import { isValidUuid } from '@/lib/feed/validation';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  const config = getFeedConfig();
  const limit = checkRateLimit(`repost:${viewerId}`, config.antiAbuse.repostPerMinute, 60_000);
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

    const result = await addRepost(admin, {
      postId,
      userId: viewerId,
      authorId: access.post.authorId,
    });
    const repostsCount = await countPostReposts(admin, postId);

    return NextResponse.json({
      reposted: true,
      alreadyReposted: !result.created,
      repostsCount,
      awarded: result.awarded,
    });
  } catch (error) {
    console.error('[posts/repost] error:', error);
    return jsonError('Failed to repost post', 500);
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

    await removeRepost(admin, { postId, userId: viewerId });
    const repostsCount = await countPostReposts(admin, postId);

    return NextResponse.json({ reposted: false, repostsCount });
  } catch (error) {
    console.error('[posts/repost] delete error:', error);
    return jsonError('Failed to remove repost', 500);
  }
}
