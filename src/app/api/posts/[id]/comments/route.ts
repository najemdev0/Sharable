import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getFeedConfig } from '@/lib/feed/config';
import { checkRateLimit } from '@/lib/feed/rate-limit';
import { loadAccessiblePost } from '@/lib/feed/server/access';
import { awardEngagementPoints, invalidateCommentPoints, type SupabaseAdmin } from '@/lib/feed/server/points';
import { jsonError, notifyUser, parseJsonBody } from '@/lib/feed/server/repost-service';
import { isValidUuid, validateCommentContent } from '@/lib/feed/validation';

interface AuthorInfo {
  full_name: string | null;
  avatar_url: string | null;
  username?: string;
}

interface CommentRow {
  id: string;
  content: string;
  created_at: string;
  author_id: string;
  parent_comment_id?: string | null;
  likes_count?: number | null;
}

async function loadAuthors(admin: SupabaseAdmin, ids: string[]): Promise<Map<string, AuthorInfo>> {
  const map = new Map<string, AuthorInfo>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return map;
  const { data } = await admin
    .from('profiles')
    .select('id, full_name, avatar_url, username')
    .in('id', unique.slice(0, 200));
  for (const profile of data ?? []) {
    map.set(profile.id, {
      full_name: profile.full_name,
      avatar_url: profile.avatar_url,
      username: profile.username,
    });
  }
  return map;
}

function formatComment(row: CommentRow, authors: Map<string, AuthorInfo>) {
  return {
    id: row.id,
    content: row.content,
    created_at: row.created_at,
    user_id: row.author_id,
    votes_count: row.likes_count ?? 0,
    user: authors.get(row.author_id) ?? { full_name: 'Unknown', avatar_url: null, username: undefined },
    replies: [] as Array<Record<string, unknown>>,
  };
}

function buildCommentTree(rows: CommentRow[], authors: Map<string, AuthorInfo>) {
  const byId = new Map<string, ReturnType<typeof formatComment> & { parent_comment_id?: string | null }>();
  for (const row of rows) {
    byId.set(row.id, { ...formatComment(row, authors), parent_comment_id: row.parent_comment_id ?? null });
  }

  const roots: Array<ReturnType<typeof formatComment>> = [];
  for (const comment of byId.values()) {
    let parentId = comment.parent_comment_id ?? null;
    if (parentId && byId.has(parentId)) {
      // Flatten deeper reply chains under the top-level comment.
      let parent = byId.get(parentId)!;
      while (parent.parent_comment_id && byId.has(parent.parent_comment_id)) {
        parent = byId.get(parent.parent_comment_id)!;
      }
      parent.replies.push(formatComment({
        id: comment.id,
        content: comment.content,
        created_at: comment.created_at,
        author_id: comment.user_id,
        likes_count: comment.votes_count,
      }, authors));
    } else {
      roots.push(comment);
    }
  }
  return roots;
}

async function syncCommentCount(admin: SupabaseAdmin, postId: string): Promise<number> {
  const { count } = await admin
    .from('comments')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId)
    .eq('is_deleted', false);
  const commentsCount = count ?? 0;
  await admin.from('posts').update({ comments_count: commentsCount }).eq('id', postId);
  return commentsCount;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const access = await loadAccessiblePost(admin, postId, viewerId);
    if (!access.ok) return jsonError(access.error, access.status);

    const { data: rows, error } = await admin
      .from('comments')
      .select('id, content, created_at, author_id, parent_comment_id, likes_count')
      .eq('post_id', postId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw error;

    const authors = await loadAuthors(admin, (rows ?? []).map((row: CommentRow) => row.author_id));
    return NextResponse.json({ data: buildCommentTree((rows ?? []) as CommentRow[], authors) });
  } catch (error) {
    console.error('[posts/comments] load error:', error);
    return jsonError('Failed to load comments', 500);
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  if (!isValidUuid(postId)) return jsonError('Post not found', 404);

  const config = getFeedConfig();
  const limit = checkRateLimit(`comment:${viewerId}`, config.antiAbuse.commentPerMinute, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many comments. Slow down.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  try {
    const body = await parseJsonBody(request);
    const validation = validateCommentContent(body.content, config.antiAbuse.commentMaxLength);
    if (!validation.ok) return jsonError(validation.error, 400);

    let parentCommentId: string | null = null;
    if (body.parentCommentId !== undefined && body.parentCommentId !== null) {
      if (typeof body.parentCommentId !== 'string' || !isValidUuid(body.parentCommentId)) {
        return jsonError('Invalid parent comment', 400);
      }
      parentCommentId = body.parentCommentId;
    }

    const admin = getSupabaseAdmin();
    const access = await loadAccessiblePost(admin, postId, viewerId);
    if (!access.ok) return jsonError(access.error, access.status);

    if (parentCommentId) {
      const { data: parent, error: parentError } = await admin
        .from('comments')
        .select('id')
        .eq('id', parentCommentId)
        .eq('post_id', postId)
        .eq('is_deleted', false)
        .maybeSingle();
      if (parentError) throw parentError;
      if (!parent) return jsonError('Parent comment not found', 404);
    }

    const { data: inserted, error } = await admin
      .from('comments')
      .insert({ post_id: postId, author_id: viewerId, content: validation.content, parent_comment_id: parentCommentId })
      .select('id, content, created_at, author_id, parent_comment_id, likes_count')
      .single();
    if (error) throw error;

    await syncCommentCount(admin, postId);

    // Points are awarded once per (post, commenter) by the unique constraint.
    const award = await awardEngagementPoints(admin, {
      postId,
      actorId: viewerId,
      authorId: access.post.authorId,
      eventType: 'comment',
      sourceId: inserted.id,
    });

    await notifyUser(admin, {
      userId: access.post.authorId,
      actorId: viewerId,
      type: 'comment',
      postId,
    });

    const authors = await loadAuthors(admin, [viewerId]);
    return NextResponse.json({
      data: formatComment(inserted as CommentRow, authors),
      awarded: award.awarded,
    });
  } catch (error) {
    console.error('[posts/comments] create error:', error);
    return jsonError('Failed to post comment', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewerId = await getAuthenticatedUserId(request);
  if (!viewerId) return jsonError('Unauthorized', 401);

  const { id: postId } = await params;
  const { searchParams } = new URL(request.url);
  const commentId = searchParams.get('commentId');

  if (!isValidUuid(postId) || !isValidUuid(commentId)) return jsonError('Comment not found', 404);

  try {
    const admin = getSupabaseAdmin();
    const { data: comment, error } = await admin
      .from('comments')
      .select('id, post_id, author_id')
      .eq('id', commentId)
      .eq('post_id', postId)
      .maybeSingle();
    if (error) throw error;
    if (!comment) return jsonError('Comment not found', 404);

    const { data: post } = await admin.from('posts').select('author_id, user_id').eq('id', postId).maybeSingle();
    const postAuthorId = post?.author_id || post?.user_id;

    if (comment.author_id !== viewerId && postAuthorId !== viewerId) {
      return jsonError('Forbidden', 403);
    }

    const { error: deleteError } = await admin
      .from('comments')
      .update({ is_deleted: true })
      .eq('id', commentId);
    if (deleteError) throw deleteError;

    const commentsCount = await syncCommentCount(admin, postId);

    if (comment.author_id !== postAuthorId) {
      const { count: remaining } = await admin
        .from('comments')
        .select('id', { count: 'exact', head: true })
        .eq('post_id', postId)
        .eq('author_id', comment.author_id)
        .eq('is_deleted', false);
      if ((remaining ?? 0) === 0) {
        await invalidateCommentPoints(admin, { postId, actorId: comment.author_id });
      }
    }

    return NextResponse.json({ deleted: true, commentsCount });
  } catch (error) {
    console.error('[posts/comments] delete error:', error);
    return jsonError('Failed to delete comment', 500);
  }
}
