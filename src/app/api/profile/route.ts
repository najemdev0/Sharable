import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

export async function PUT(req: NextRequest) {
  try {
    const profileId = await getAuthenticatedUserId(req);
    if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const update: Record<string, string | null> = {};

    if ('full_name' in body) {
      const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
      if (!fullName) return NextResponse.json({ error: 'Full name is required' }, { status: 400 });
      if (fullName.length > 50) return NextResponse.json({ error: 'Full name is too long' }, { status: 400 });
      update.full_name = fullName;
    }

    if ('bio' in body) {
      const bio = typeof body.bio === 'string' ? body.bio.trim() : '';
      if (bio.length > 160) return NextResponse.json({ error: 'Bio must be 160 characters or less' }, { status: 400 });
      update.bio = bio || null;
    }

    if ('location' in body) {
      const location = typeof body.location === 'string' ? body.location.trim() : '';
      if (location.length > 80) return NextResponse.json({ error: 'Location is too long' }, { status: 400 });
      update.location = location || null;
    }

    if ('website' in body) {
      const website = typeof body.website === 'string' ? body.website.trim() : '';
      if (website.length > 200) return NextResponse.json({ error: 'Website is too long' }, { status: 400 });
      update.website = website || null;
    }

    if ('avatar_url' in body) {
      const avatarUrl = typeof body.avatar_url === 'string' ? body.avatar_url.trim() : '';
      if (avatarUrl.length > 500) return NextResponse.json({ error: 'Invalid avatar' }, { status: 400 });
      update.avatar_url = avatarUrl || null;
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update(update)
      .eq('id', profileId)
      .select('id, user_id, username, full_name, avatar_url, bio, location, website')
      .single();

    if (error || !data) {
      return NextResponse.json({ error: error?.message || 'Failed to update profile' }, { status: 500 });
    }

    return NextResponse.json({ profile: data });
  } catch (error: any) {
    console.error('[profile] update error:', error);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
