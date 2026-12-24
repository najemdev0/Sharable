import { NextResponse } from 'next/server';
import { awardEngagementPoints, type SupabaseAdmin } from './points';

const UNIQUE_VIOLATION = '23505';

export interface RepostResult {
  created: boolean;
  awarded: boolean;
  points: number;
}

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const NOTIFICATION_PREF_COLUMNS: Record<string, string> = {
  like: 'notify_likes',
  comment: 'notify_comments',
  repost: 'notify_reposts',
  follow: 'notify_followers',
};

export async function notifyUser(
  admin: SupabaseAdmin,
  params: { userId: string; actorId: string; type: string; postId?: string | null },
): Promise<void> {
  if (params.userId === params.actorId) return;
  try {
    const prefColumn = NOTIFICATION_PREF_COLUMNS[params.type];
    if (prefColumn) {
      const { data: preferences } = await admin
        .from('profiles')
        .select(prefColumn)
        .eq('id', params.userId)
        .maybeSingle();
      if (preferences && (preferences as unknown as Record<string, unknown>)[prefColumn] === false) return;
    }

    const { error } = await admin.from('notifications').insert({
      user_id: params.userId,
      triggered_by: params.actorId,
      type: params.type,
      post_id: params.postId ?? null,
      is_read: false,
    });
    if (error) console.error('[feed/notify] notification error:', error);
  } catch (error) {
    console.error('[feed/notify] notification error:', error);
  }
}

/**
 * Creates a repost row and awards repost points once per user/post.
 * Duplicate requests are idempotent and never award a second time.
 */
export async function addRepost(
  admin: SupabaseAdmin,
  params: { postId: string; userId: string; authorId: string },
): Promise<RepostResult> {
  const { data: existing } = await admin
    .from('reposts')
    .select('id')
    .eq('user_id', params.userId)
    .eq('post_id', params.postId)
    .maybeSingle();

  if (existing) return { created: false, awarded: false, points: 0 };

  const { data: repost, error } = await admin
    .from('reposts')
    .insert({ user_id: params.userId, post_id: params.postId })
    .select('id')
    .single();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { created: false, awarded: false, points: 0 };
    throw error;
  }

  const award = await awardEngagementPoints(admin, {
    postId: params.postId,
    actorId: params.userId,
    authorId: params.authorId,
    eventType: 'repost',
    sourceId: repost.id,
  });

  await notifyUser(admin, {
    userId: params.authorId,
    actorId: params.userId,
    type: 'repost',
    postId: params.postId,
  });

  return { created: true, awarded: award.awarded, points: award.points };
}

export async function removeRepost(
  admin: SupabaseAdmin,
  params: { postId: string; userId: string },
): Promise<void> {
  const { error } = await admin
    .from('reposts')
    .delete()
    .eq('user_id', params.userId)
    .eq('post_id', params.postId);
  if (error) throw error;
}

export async function countPostReposts(admin: SupabaseAdmin, postId: string): Promise<number> {
  const { count } = await admin
    .from('reposts')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId);
  return count ?? 0;
}
