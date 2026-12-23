import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getPostFeedAnalytics } from '@/lib/feed/server/analytics';
import { jsonError } from '@/lib/feed/server/repost-service';
import { isValidUuid } from '@/lib/feed/validation';

export const dynamic = 'force-dynamic';

// Internal evaluation metrics for a post, available only to its author.
export async function GET(request: NextRequest) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { searchParams } = new URL(request.url);
  const postId = searchParams.get('postId');
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const { data: post, error } = await admin
      .from('posts')
      .select('id, author_id, user_id')
      .eq('id', postId)
      .maybeSingle();
    if (error) throw error;
    if (!post) return jsonError('Post not found', 404);

    const authorId = post.author_id || post.user_id;
    if (authorId !== viewerId) return jsonError('Forbidden', 403);

    const analytics = await getPostFeedAnalytics(postId);
    if (!analytics) return jsonError('Post not found', 404);

    return NextResponse.json({ data: analytics }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[feed/analytics] error:', error);
    return jsonError('Failed to load analytics', 500);
  }
}
