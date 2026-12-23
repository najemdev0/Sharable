import { getSupabaseAdmin, getSupabasePublic } from '@/lib/supabase/server-client';
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth-utils';


export async function GET(req: NextRequest) {
  const supabaseAdmin = getSupabaseAdmin();
  try {
    const sessionToken = req.cookies.get('sb-auth-token')?.value;
    if (!sessionToken) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    const payload = await verifyToken(sessionToken);
    if (!payload || !payload.userId) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    // Get user profile (never return password_hash or other private columns)
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, user_id, username, full_name, avatar_url, bio, location, website, account_type, followers_count, following_count, post_display_mode, created_at')
      .or(`id.eq.${payload.userId},user_id.eq.${payload.userId}`)
      .single();

    if (profileError || !profile) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    // Return mocked user object to maintain compatibility
    const response = NextResponse.json({
      user: {
        id: profile.id,
        email: `${profile.username}@sharable.com`,
        user_metadata: {
          username: profile.username,
          full_name: profile.full_name
        },
        profile
      }
    });
    // Never cache the session response so logout/login state is always current.
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error: any) {
    return NextResponse.json({ user: null, error: error.message }, { status: 500 });
  }
}
