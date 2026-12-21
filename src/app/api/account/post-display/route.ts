import { NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { isPostDisplayMode } from '@/lib/post-display';

function isMissingColumnError(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204';
}

export async function GET(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('post_display_mode')
      .eq('id', profileId)
      .maybeSingle();

    if (error) {
      if (isMissingColumnError(error)) return NextResponse.json({ mode: 'full_name' });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      mode: isPostDisplayMode(data?.post_display_mode) ? data.post_display_mode : 'full_name',
    });
  } catch (error: any) {
    console.error('[account/post-display] load error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to load preference' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const mode = (body as { mode?: unknown } | null)?.mode;
  if (!isPostDisplayMode(mode)) {
    return NextResponse.json({ error: 'Invalid display mode' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update({ post_display_mode: mode })
      .eq('id', profileId)
      .select('post_display_mode')
      .single();

    if (error) {
      if (isMissingColumnError(error)) {
        return NextResponse.json(
          { error: 'Post display setting is unavailable until the database migration is applied' },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ mode: isPostDisplayMode(data?.post_display_mode) ? data.post_display_mode : mode });
  } catch (error: any) {
    console.error('[account/post-display] save error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to save preference' }, { status: 500 });
  }
}
