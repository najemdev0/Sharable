import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { loadAccessiblePost } from '@/lib/feed/server/access';
import { addRepost, countPostReposts, removeRepost } from '@/lib/feed/server/repost-service';
import { isValidUuid } from '@/lib/feed/validation';

// Reposts are validated and rewarded server-side so repeated requests can
// never farm points. The legacy endpoint shares the same service as
// /api/posts/[id]/repost.
export async function POST(req: NextRequest) {
  const authUserId = await getAuthenticatedUserId(req);
  if (!authUserId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { user_id, post_id } = await req.json();

    if (!isValidUuid(post_id) || !isValidUuid(user_id)) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (user_id !== authUserId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const access = await loadAccessiblePost(supabaseAdmin, post_id, authUserId);
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

    const result = await addRepost(supabaseAdmin, {
      postId: post_id,
      userId: authUserId,
      authorId: access.post.authorId,
    });
    const repostsCount = await countPostReposts(supabaseAdmin, post_id);

    return NextResponse.json({
      success: true,
      alreadyReposted: !result.created,
      awarded: result.awarded,
      repostsCount,
    });
  } catch (error: any) {
    console.error('Repost error:', error);
    return NextResponse.json({ error: 'Failed to repost' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const authUserId = await getAuthenticatedUserId(req);
  if (!authUserId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { user_id, post_id } = await req.json();

    if (!isValidUuid(post_id) || !isValidUuid(user_id)) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (user_id !== authUserId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    await removeRepost(supabaseAdmin, { postId: post_id, userId: authUserId });
    const repostsCount = await countPostReposts(supabaseAdmin, post_id);

    return NextResponse.json({ success: true, repostsCount });
  } catch (error: any) {
    console.error('Unrepost error:', error);
    return NextResponse.json({ error: 'Failed to remove repost' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const supabaseAdmin = getSupabaseAdmin();
  try {
    const { searchParams } = new URL(req.url);
    const user_id = searchParams.get('user_id');
    const post_id = searchParams.get('post_id');

    if (!isValidUuid(user_id) || !isValidUuid(post_id)) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    }

    const { data } = await supabaseAdmin
      .from('reposts')
      .select('id')
      .eq('user_id', user_id)
      .eq('post_id', post_id)
      .maybeSingle();

    return NextResponse.json({ isReposted: !!data });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to check repost' }, { status: 500 });
  }
}
