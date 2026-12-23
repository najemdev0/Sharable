import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { jsonError } from '@/lib/feed/server/repost-service';
import { isValidUuid } from '@/lib/feed/validation';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const { data: post } = await admin.from('posts').select('id').eq('id', postId).maybeSingle();
    if (!post) return jsonError('Post not found', 404);

    const { error } = await admin
      .from('post_hides')
      .upsert({ user_id: viewerId, post_id: postId }, { onConflict: 'user_id,post_id', ignoreDuplicates: true });
    if (error) throw error;

    return NextResponse.json({ hidden: true });
  } catch (error) {
    console.error('[posts/hide] error:', error);
    return jsonError('Failed to hide post', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from('post_hides')
      .delete()
      .eq('user_id', viewerId)
      .eq('post_id', postId);
    if (error) throw error;

    return NextResponse.json({ hidden: false });
  } catch (error) {
    console.error('[posts/hide] error:', error);
    return jsonError('Failed to unhide post', 500);
  }
}
