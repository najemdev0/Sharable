import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

async function syncCommentCount(postId: string) {
  const supabaseAdmin = getSupabaseAdmin();
  const { count } = await supabaseAdmin
    .from('comments')
    .select('*', { count: 'exact', head: true })
    .eq('post_id', postId)
    .eq('is_deleted', false);
  const commentsCount = count ?? 0;
  await supabaseAdmin.from('posts').update({ comments_count: commentsCount }).eq('id', postId);
  return commentsCount;
}

export async function POST(req: NextRequest) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const postId = typeof body.postId === 'string' ? body.postId : '';
    const content = typeof body.content === 'string' ? body.content.trim() : '';

    if (!postId) return NextResponse.json({ error: 'Post is required' }, { status: 400 });
    if (!content) return NextResponse.json({ error: 'Comment cannot be empty' }, { status: 400 });
    if (content.length > 1000) return NextResponse.json({ error: 'Comment is too long' }, { status: 400 });

    const supabaseAdmin = getSupabaseAdmin();
    const { data: post } = await supabaseAdmin
      .from('posts')
      .select('id, author_id, user_id')
      .eq('id', postId)
      .maybeSingle();

    if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 });

    const { data: comment, error } = await supabaseAdmin
      .from('comments')
      .insert({
        post_id: postId,
        author_id: profileId,
        content,
      })
      .select('id, content, created_at, author_id, likes_count')
      .single();

    if (error || !comment) throw error || new Error('Failed to create comment');

    const { data: author } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, avatar_url, username')
      .eq('id', profileId)
      .maybeSingle();

    const ownerId = post.author_id || post.user_id;
    if (ownerId && ownerId !== profileId) {
      const { error: notificationError } = await supabaseAdmin.from('notifications').insert({
        user_id: ownerId,
        triggered_by: profileId,
        type: 'comment',
        post_id: postId,
        comment_id: comment.id,
        is_read: false,
      });
      if (notificationError) console.error('[comments] notification error:', notificationError);
    }

    const commentsCount = await syncCommentCount(postId);

    return NextResponse.json({
      comment: { ...comment, author: author || null },
      commentsCount,
    });
  } catch (error: any) {
    console.error('[comments] create error:', error);
    return NextResponse.json({ error: 'Failed to post comment' }, { status: 500 });
  }
}
