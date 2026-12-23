import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getFeedConfig } from '@/lib/feed/config';
import { checkRateLimit } from '@/lib/feed/rate-limit';
import { jsonError, parseJsonBody } from '@/lib/feed/server/repost-service';
import { isValidUuid, validateReportReason } from '@/lib/feed/validation';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  const config = getFeedConfig();
  const limit = checkRateLimit(`report:${viewerId}`, 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Slow down.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  try {
    const body = await parseJsonBody(request);
    const reason = validateReportReason(body.reason, config.antiAbuse.reportReasonMaxLength);

    const admin = getSupabaseAdmin();
    const { data: post } = await admin.from('posts').select('id').eq('id', postId).maybeSingle();
    if (!post) return jsonError('Post not found', 404);

    const { error } = await admin
      .from('post_reports')
      .upsert(
        { reporter_id: viewerId, post_id: postId, reason, status: 'open' },
        { onConflict: 'reporter_id,post_id', ignoreDuplicates: true },
      );
    if (error) throw error;

    return NextResponse.json({ reported: true });
  } catch (error) {
    console.error('[posts/report] error:', error);
    return jsonError('Failed to report post', 500);
  }
}
