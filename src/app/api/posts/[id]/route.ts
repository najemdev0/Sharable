import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

async function getOwnedPost(postId: string, profileId: string) {
  const supabaseAdmin = getSupabaseAdmin();
  const { data: post } = await supabaseAdmin
    .from('posts')
    .select('id, author_id, user_id, content, media_url, media_urls')
    .eq('id', postId)
    .maybeSingle();

  if (!post) return { error: 'Post not found', status: 404 as const };
  const ownerId = post.author_id || post.user_id;
  if (ownerId !== profileId) return { error: 'Forbidden', status: 403 as const };
  return { post };
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const owned = await getOwnedPost(id, profileId);
    if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status });

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) return NextResponse.json({ error: 'Post text cannot be empty' }, { status: 400 });
    if (content.length > 2000) return NextResponse.json({ error: 'Post text is too long' }, { status: 400 });

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('posts')
      .update({ content, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id, content')
      .single();

    if (error) throw error;
    return NextResponse.json({ post: data });
  } catch (error: any) {
    console.error('[posts/update] error:', error);
    return NextResponse.json({ error: 'Failed to update post' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const owned = await getOwnedPost(id, profileId);
    if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status });

    const supabaseAdmin = getSupabaseAdmin();
    const { error } = await supabaseAdmin.from('posts').delete().eq('id', id);
    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[posts/delete] error:', error);
    return NextResponse.json({ error: 'Failed to delete post' }, { status: 500 });
  }
}
