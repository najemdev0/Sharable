import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

const MVP_TYPES = ['like', 'comment', 'follow'];

export async function GET(req: NextRequest) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const supabaseAdmin = getSupabaseAdmin();
    const { searchParams } = new URL(req.url);

    if (searchParams.get('count') === 'unread') {
      const { count, error } = await supabaseAdmin
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', profileId)
        .eq('is_read', false)
        .in('type', MVP_TYPES);
      if (error) throw error;
      return NextResponse.json({ count: count ?? 0 });
    }

    const { data, error } = await supabaseAdmin
      .from('notifications')
      .select(`
        id,
        type,
        is_read,
        created_at,
        post_id,
        comment_id,
        from_user:profiles!notifications_triggered_by_fkey(full_name, avatar_url, username)
      `)
      .eq('user_id', profileId)
      .in('type', MVP_TYPES)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw error;

    const notifications = (data || [])
      .map((row: any) => ({
        id: row.id,
        type: row.type,
        read: row.is_read === true,
        created_at: row.created_at,
        post_id: row.post_id,
        comment_id: row.comment_id,
        from_user: Array.isArray(row.from_user) ? row.from_user[0] : row.from_user,
      }))
      .filter((row) => row.from_user);

    return NextResponse.json({ notifications });
  } catch (error: any) {
    console.error('[notifications] load error:', error);
    return NextResponse.json({ error: 'Failed to load notifications' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const supabaseAdmin = getSupabaseAdmin();
    const { error } = await supabaseAdmin
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', profileId)
      .eq('is_read', false);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[notifications] mark read error:', error);
    return NextResponse.json({ error: 'Failed to update notifications' }, { status: 500 });
  }
}
