import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { jsonError } from '@/lib/feed/server/repost-service';
import { isValidUuid } from '@/lib/feed/validation';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: targetId } = await params;
  if (!isValidUuid(targetId)) return jsonError('User not found', 404);
  if (targetId === viewerId) return jsonError('You cannot block yourself', 400);

  try {
    const admin = getSupabaseAdmin();
    const { data: target } = await admin.from('profiles').select('id').eq('id', targetId).maybeSingle();
    if (!target) return jsonError('User not found', 404);

    const { error } = await admin
      .from('user_blocks')
      .upsert({ blocker_id: viewerId, blocked_id: targetId }, { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true });
    if (error) throw error;

    // Blocking also removes follow relationships in both directions.
    await admin
      .from('follows')
      .delete()
      .eq('follower_id', viewerId)
      .eq('following_id', targetId);
    await admin
      .from('follows')
      .delete()
      .eq('follower_id', targetId)
      .eq('following_id', viewerId);

    return NextResponse.json({ blocked: true });
  } catch (error) {
    console.error('[users/block] error:', error);
    return jsonError('Failed to block user', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: targetId } = await params;
  if (!isValidUuid(targetId)) return jsonError('User not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from('user_blocks')
      .delete()
      .eq('blocker_id', viewerId)
      .eq('blocked_id', targetId);
    if (error) throw error;

    return NextResponse.json({ blocked: false });
  } catch (error) {
    console.error('[users/block] error:', error);
    return jsonError('Failed to unblock user', 500);
  }
}
