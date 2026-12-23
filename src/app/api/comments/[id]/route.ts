import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const supabaseAdmin = getSupabaseAdmin();

    const { data: comment } = await supabaseAdmin
      .from('comments')
      .select('id, author_id, post_id')
      .eq('id', id)
      .maybeSingle();

    if (!comment) return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    if (comment.author_id !== profileId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { error } = await supabaseAdmin.from('comments').delete().eq('id', id);
    if (error) throw error;

    const { count } = await supabaseAdmin
      .from('comments')
      .select('*', { count: 'exact', head: true })
      .eq('post_id', comment.post_id)
      .eq('is_deleted', false);
    const commentsCount = count ?? 0;
    await supabaseAdmin.from('posts').update({ comments_count: commentsCount }).eq('id', comment.post_id);

    return NextResponse.json({ success: true, commentsCount });
  } catch (error: any) {
    console.error('[comments/delete] error:', error);
    return NextResponse.json({ error: 'Failed to delete comment' }, { status: 500 });
  }
}
