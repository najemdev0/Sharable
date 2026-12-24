import { NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { verifyProfilePassword } from '@/lib/server/settings';

const STORAGE_BUCKETS = ['posts', 'avatars', 'covers', 'stories'];

async function removeBy(admin: any, table: string, column: string, value: string) {
  try {
    const { error } = await admin.from(table).delete().eq(column, value);
    if (error) console.error(`[delete-account] ${table}.${column}:`, error.message);
  } catch (error) {
    console.error(`[delete-account] ${table}.${column} failed:`, error);
  }
}

async function removeIn(admin: any, table: string, column: string, values: string[]) {
  if (values.length === 0) return;
  try {
    for (let index = 0; index < values.length; index += 100) {
      const chunk = values.slice(index, index + 100);
      const { error } = await admin.from(table).delete().in(column, chunk);
      if (error) console.error(`[delete-account] ${table}.${column}:`, error.message);
    }
  } catch (error) {
    console.error(`[delete-account] ${table}.${column} failed:`, error);
  }
}

async function removeStorageFolder(admin: any, profileId: string) {
  for (const bucket of STORAGE_BUCKETS) {
    try {
      const { data: files, error } = await admin.storage.from(bucket).list(profileId, { limit: 1000 });
      if (error) {
        console.error(`[delete-account] list ${bucket}:`, error.message);
        continue;
      }
      if (!files || files.length === 0) continue;
      const paths = files.filter((file: any) => file.name).map((file: any) => `${profileId}/${file.name}`);
      if (paths.length === 0) continue;
      const { error: removeError } = await admin.storage.from(bucket).remove(paths);
      if (removeError) console.error(`[delete-account] remove ${bucket}:`, removeError.message);
    } catch (error) {
      console.error(`[delete-account] storage ${bucket} failed:`, error);
    }
  }
}

export async function POST(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: { password?: unknown; confirmation?: unknown };
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const confirmation = typeof body.confirmation === 'string' ? body.confirmation.trim() : '';

  if (confirmation !== 'DELETE') {
    return NextResponse.json({ error: 'Type DELETE to confirm account deletion' }, { status: 400 });
  }
  if (!password) {
    return NextResponse.json({ error: 'Password is required' }, { status: 400 });
  }

  try {
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, user_id, username, password_hash')
      .eq('id', profileId)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

    const passwordMatches = await verifyProfilePassword(profile, password);
    if (!passwordMatches) {
      return NextResponse.json({ error: 'Password is incorrect' }, { status: 401 });
    }

    const [{ data: postsByAuthor }, { data: postsByUser }] = await Promise.all([
      admin.from('posts').select('id').eq('author_id', profileId),
      admin.from('posts').select('id').eq('user_id', profileId),
    ]);
    const postIds = Array.from(
      new Set([...(postsByAuthor ?? []), ...(postsByUser ?? [])].map((row: any) => row.id).filter(Boolean))
    );

    const [{ data: commentsByAuthor }, commentsOnPostsResult] = await Promise.all([
      admin.from('comments').select('id').eq('author_id', profileId),
      postIds.length > 0
        ? admin.from('comments').select('id').in('post_id', postIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const commentIds = Array.from(
      new Set(
        [...(commentsByAuthor ?? []), ...((commentsOnPostsResult as any)?.data ?? [])]
          .map((row: any) => row.id)
          .filter(Boolean)
      )
    );

    await removeStorageFolder(admin, profileId);

    await removeBy(admin, 'likes', 'profile_id', profileId);
    await removeIn(admin, 'likes', 'post_id', postIds);
    await removeIn(admin, 'likes', 'comment_id', commentIds);

    await removeBy(admin, 'reposts', 'user_id', profileId);
    await removeIn(admin, 'reposts', 'post_id', postIds);

    await removeBy(admin, 'reports', 'reporter_id', profileId);

    await removeBy(admin, 'shares', 'shared_by', profileId);
    await removeIn(admin, 'shares', 'post_id', postIds);

    await removeBy(admin, 'feed_point_events', 'user_id', profileId);
    await removeIn(admin, 'feed_point_events', 'post_id', postIds);

    await removeBy(admin, 'notifications', 'user_id', profileId);
    await removeBy(admin, 'notifications', 'triggered_by', profileId);
    await removeIn(admin, 'notifications', 'post_id', postIds);
    await removeIn(admin, 'notifications', 'comment_id', commentIds);

    await removeBy(admin, 'messages', 'sender_id', profileId);
    await removeBy(admin, 'messages', 'recipient_id', profileId);

    await removeBy(admin, 'user_blocks', 'blocker_id', profileId);
    await removeBy(admin, 'user_blocks', 'blocked_id', profileId);

    await removeBy(admin, 'follows', 'follower_id', profileId);
    await removeBy(admin, 'follows', 'following_id', profileId);

    await removeBy(admin, 'push_subscriptions', 'user_id', profileId);

    await removeIn(admin, 'comments', 'id', commentIds);
    await removeIn(admin, 'posts', 'id', postIds);

    const { error: profileDeleteError } = await admin.from('profiles').delete().eq('id', profileId);
    if (profileDeleteError) throw profileDeleteError;

    if (profile.user_id) {
      try {
        const { error: authDeleteError } = await admin.auth.admin.deleteUser(profile.user_id);
        if (authDeleteError) console.error('[delete-account] auth user delete error:', authDeleteError.message);
      } catch (error) {
        console.error('[delete-account] auth user delete failed:', error);
      }
    }

    const response = NextResponse.json({ success: true });
    response.cookies.set('sb-auth-token', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });
    return response;
  } catch (error: any) {
    console.error('[delete-account] error:', error);
    return NextResponse.json({ error: 'Could not delete your account. Please try again.' }, { status: 500 });
  }
}
