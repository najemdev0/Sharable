import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getFeedConfig } from '@/lib/feed/config';
import { getFeedPage, type FeedMode } from '@/lib/feed/server/feed-service';
import { jsonError } from '@/lib/feed/server/repost-service';
import { clampPageSize } from '@/lib/feed/validation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  try {
    const { searchParams } = new URL(request.url);
    const modeParam = searchParams.get('mode');
    const mode: FeedMode = modeParam === 'following' ? 'following' : 'hybrid';
    const config = getFeedConfig();
    const pageSize = clampPageSize(searchParams.get('limit'), config.defaultPageSize, config.maxPageSize);

    const page = await getFeedPage({
      viewerId,
      mode,
      cursor: searchParams.get('cursor'),
      pageSize,
    });

    return NextResponse.json(page, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[feed] failed to build feed page:', error);
    return jsonError('Failed to load feed', 500);
  }
}
