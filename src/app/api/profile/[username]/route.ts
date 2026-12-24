import { NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { isBlockedBetween } from '@/lib/server/visibility';

export async function GET(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const normalized = (username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,15}$/.test(normalized)) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  const viewerId = await getAuthenticatedUserId(request);

  try {
    const admin = getSupabaseAdmin();
    const { data: profile, error } = await admin
      .from('profiles')
      .select(
        'id, full_name, username, avatar_url, cover_url, identity_tag, bio, description, date_of_birth, gender, relationship_status, since, org_type, location, website, is_public, created_at, last_seen, status, account_type'
      )
      .eq('username', normalized)
      .maybeSingle();

    if (error) throw error;
    if (!profile) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    if (viewerId && viewerId !== profile.id) {
      const blocked = await isBlockedBetween(admin, viewerId, profile.id);
      if (blocked) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const isSelf = viewerId === profile.id;
    let isFollowing = false;

    if (viewerId && !isSelf) {
      const { data: follow } = await admin
        .from('follows')
        .select('id')
        .eq('follower_id', viewerId)
        .eq('following_id', profile.id)
        .maybeSingle();
      isFollowing = Boolean(follow);
    }

    const canViewPosts = isSelf || profile.is_public !== false || isFollowing;
    let posts: any[] = [];

    if (canViewPosts) {
      const { data: postRows, error: postsError } = await admin
        .from('posts')
        .select(
          `*, user:profiles!posts_author_id_fkey(id, full_name, avatar_url, username, post_display_mode)`
        )
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(100);

      if (postsError) {
        console.error('[profile] posts load error:', postsError);
      } else {
        posts = postRows ?? [];
      }
    }

    return NextResponse.json({
      profile,
      posts,
      isFollowing,
      canViewPosts,
    });
  } catch (error: any) {
    console.error('[profile] load error:', error);
    return NextResponse.json({ error: 'Failed to load profile' }, { status: 500 });
  }
}
