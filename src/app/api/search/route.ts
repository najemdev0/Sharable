import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { verifyToken } from '@/lib/auth-utils';
import { filterVisiblePosts } from '@/lib/server/visibility';


export async function GET(req: NextRequest) {
  const supabaseAdmin = getSupabaseAdmin();
  try {
    // Search requires authentication
    const token = req.cookies.get('sb-auth-token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = await verifyToken(token);
    if (!payload?.userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const viewerId = payload.userId as string;

    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q');
    const type = searchParams.get('type') || 'all';
    const isRandom = searchParams.get('random') === 'true';

    // Stories and Communities are disabled for now.
    if (type === 'communities' || type === 'stories') {
      return NextResponse.json({ error: 'This feature is not available.' }, { status: 404 });
    }

    // Handle random content requests
    if (isRandom) {
      if (type === 'users') {
        const { data: users, error } = await supabaseAdmin
          .from('profiles')
          .select('id, full_name, username, avatar_url, bio')
          .order('created_at', { ascending: false })
          .limit(10);

        if (error) throw error;
        return NextResponse.json({ users: users || [] });
      }

      if (type === 'posts') {
        const { data: posts, error } = await supabaseAdmin
          .from('posts')
          .select(`
            id,
            content,
            media_url,
            media_type,
            created_at,
            user:profiles!posts_author_id_fkey(id, full_name, username, avatar_url, post_display_mode, is_public)
          `)
          .order('created_at', { ascending: false })
          .limit(10);

        if (error) throw error;
        const visiblePosts = await filterVisiblePosts(supabaseAdmin, viewerId, posts || []);
        return NextResponse.json({ posts: visiblePosts });
      }

      // Get all random content (users, posts, hashtags)
      const [usersRes, postsRes] = await Promise.all([
        supabaseAdmin
          .from('profiles')
          .select('id, full_name, username, avatar_url, bio')
          .order('created_at', { ascending: false })
          .limit(5),
        supabaseAdmin
          .from('posts')
          .select(`
            id,
            content,
            media_url,
            media_type,
            created_at,
            user:profiles!posts_author_id_fkey(id, full_name, username, avatar_url, post_display_mode, is_public)
          `)
          .order('created_at', { ascending: false })
          .limit(5),
      ]);

      const visiblePosts = await filterVisiblePosts(supabaseAdmin, viewerId, postsRes.data || []);

      return NextResponse.json({
        users: usersRes.data || [],
        posts: visiblePosts,
        hashtags: [],
      });
    }

    if (!query || query.length < 2) {
      return NextResponse.json({ users: [], posts: [] });
    }

    const searchTerm = `%${query}%`;

    if (type === 'users' || type === 'all') {
      const { data: users, error: usersError } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, username, avatar_url, bio')
        .or(`username.ilike.${searchTerm},full_name.ilike.${searchTerm}`)
        .limit(20);

      if (usersError) throw usersError;

      if (type === 'users') {
        return NextResponse.json({ users: users || [] });
      }

      if (type === 'all') {
        const { data: posts } = await supabaseAdmin
          .from('posts')
          .select(`
            id,
            content,
            media_url,
            media_type,
            created_at,
            user:profiles!posts_author_id_fkey(id, full_name, username, avatar_url, post_display_mode, is_public)
          `)
          .ilike('content', searchTerm)
          .order('created_at', { ascending: false })
          .limit(20);

        const visiblePosts = await filterVisiblePosts(supabaseAdmin, viewerId, posts || []);

        return NextResponse.json({
          users: users || [],
          posts: visiblePosts,
        });
      }
    }

    if (type === 'posts') {
      const { data: posts, error: postsError } = await supabaseAdmin
        .from('posts')
        .select(`
          id,
          content,
          media_url,
          media_type,
          created_at,
          user:profiles!posts_author_id_fkey(id, full_name, username, avatar_url, post_display_mode, is_public)
        `)
        .ilike('content', searchTerm)
        .order('created_at', { ascending: false })
        .limit(20);

      if (postsError) throw postsError;

      const visiblePosts = await filterVisiblePosts(supabaseAdmin, viewerId, posts || []);
      return NextResponse.json({ posts: visiblePosts });
    }

    return NextResponse.json({ users: [], posts: [] });
  } catch (error: any) {
    console.error('Search error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
