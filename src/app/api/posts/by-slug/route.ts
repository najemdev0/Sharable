import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { isBlockedBetween } from '@/lib/server/visibility';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const username = (searchParams.get('username') || '').trim().toLowerCase();
  const slug = (searchParams.get('slug') || '').trim();

  if (!/^[a-z0-9_]{3,15}$/.test(username) || !slug) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 });
  }

  const viewerId = await getAuthenticatedUserId(request);

  try {
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, username, is_public')
      .eq('username', username)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!profile) return NextResponse.json({ error: 'Post not found' }, { status: 404 });

    if (viewerId && viewerId !== profile.id) {
      const blocked = await isBlockedBetween(admin, viewerId, profile.id);
      if (blocked) return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    if (profile.is_public === false && viewerId !== profile.id) {
      let canView = false;
      if (viewerId) {
        const { data: follow } = await admin
          .from('follows')
          .select('id')
          .eq('follower_id', viewerId)
          .eq('following_id', profile.id)
          .maybeSingle();
        canView = Boolean(follow);
      }
      if (!canView) {
        return NextResponse.json({ error: 'This post is from a private account' }, { status: 403 });
      }
    }

    const { data: post, error: postError } = await admin
      .from('posts')
      .select(
        `id, user_id, author_id, content, media_url, media_type, media_urls, media_types, slug, created_at, post_number, location_name, location_latitude, location_longitude, likes_count, comments_count,
         user:profiles!posts_author_id_fkey(id, full_name, username, avatar_url, post_display_mode)`
      )
      .eq('slug', slug)
      .or(`user_id.eq.${profile.id},author_id.eq.${profile.id}`)
      .maybeSingle();

    if (postError) throw postError;
    if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 });

    return NextResponse.json({ post });
  } catch (error: any) {
    console.error('[posts/by-slug] error:', error);
    return NextResponse.json({ error: 'Failed to load post' }, { status: 500 });
  }
}
