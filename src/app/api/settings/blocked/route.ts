import { NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';

export async function GET(request: Request) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const admin = getSupabaseAdmin();
    const { data: blocks, error } = await admin
      .from('user_blocks')
      .select('blocked_id, created_at')
      .eq('blocker_id', viewerId)
      .order('created_at', { ascending: false });

    if (error) throw error;

    const blockedIds = Array.from(new Set((blocks ?? []).map((row: any) => row.blocked_id).filter(Boolean)));
    if (blockedIds.length === 0) return NextResponse.json({ users: [] });

    const { data: profiles } = await admin
      .from('profiles')
      .select('id, full_name, username, avatar_url')
      .in('id', blockedIds);

    const profileMap = new Map<string, any>();
    for (const profile of profiles ?? []) profileMap.set(profile.id, profile);

    const users = (blocks ?? [])
      .map((row: any) => {
        const profile = profileMap.get(row.blocked_id);
        if (!profile) return null;
        return {
          id: row.blocked_id,
          blockedAt: row.created_at,
          profile: {
            id: profile.id,
            fullName: profile.full_name || '',
            username: profile.username || '',
            avatarUrl: profile.avatar_url || '',
          },
        };
      })
      .filter(Boolean);

    return NextResponse.json({ users });
  } catch (error: any) {
    console.error('[settings/blocked] load error:', error);
    return NextResponse.json({ error: 'Failed to load blocked users' }, { status: 500 });
  }
}
