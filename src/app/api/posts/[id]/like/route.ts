import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

async function syncLikeCount(postId: string) {
  const supabaseAdmin = getSupabaseAdmin();
  const { count } = await supabaseAdmin
    .from('likes')
    .select('*', { count: 'exact', head: true })
    .eq('post_id', postId);
  const likesCount = count ?? 0;
  await supabaseAdmin.from('posts').update({ likes_count: likesCount }).eq('id', postId);
  return likesCount;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id: postId } = await params;
    const supabaseAdmin = getSupabaseAdmin();
    const { data: post } = await supabaseAdmin
      .from('posts')
      .select('id, author_id, user_id')
      .eq('id', postId)
      .maybeSingle();

    if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 });

    const { data: existing } = await supabaseAdmin
      .from('likes')
      .select('id')
      .eq('profile_id', profileId)
      .eq('post_id', postId)
      .not('post_id', 'is', null)
      .limit(1)
      .maybeSingle();

    if (!existing) {
      const { error } = await supabaseAdmin.from('likes').insert({
        profile_id: profileId,
        post_id: postId,
      });
      if (error) throw error;

      const ownerId = post.author_id || post.user_id;
      if (ownerId && ownerId !== profileId) {
        const { error: notificationError } = await supabaseAdmin.from('notifications').insert({
          user_id: ownerId,
          triggered_by: profileId,
          type: 'like',
          post_id: postId,
          is_read: false,
        });
        if (notificationError) console.error('[posts/like] notification error:', notificationError);
      }
    }

    const likesCount = await syncLikeCount(postId);
    return NextResponse.json({ liked: true, likesCount });
  } catch (error: any) {
    console.error('[posts/like] like error:', error);
    return NextResponse.json({ error: 'Failed to like post' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id: postId } = await params;
    const supabaseAdmin = getSupabaseAdmin();
    const { data: post } = await supabaseAdmin
      .from('posts')
      .select('id, author_id, user_id')
      .eq('id', postId)
      .maybeSingle();

    if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 });

    const { error } = await supabaseAdmin
      .from('likes')
      .delete()
      .eq('profile_id', profileId)
      .eq('post_id', postId);
    if (error) throw error;

    const ownerId = post.author_id || post.user_id;
    if (ownerId && ownerId !== profileId) {
      await supabaseAdmin
        .from('notifications')
        .delete()
        .eq('user_id', ownerId)
        .eq('triggered_by', profileId)
        .eq('type', 'like')
        .eq('post_id', postId);
    }

    const likesCount = await syncLikeCount(postId);
    return NextResponse.json({ liked: false, likesCount });
  } catch (error: any) {
    console.error('[posts/like] unlike error:', error);
    return NextResponse.json({ error: 'Failed to unlike post' }, { status: 500 });
  }
}
