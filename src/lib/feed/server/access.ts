import type { SupabaseAdmin } from './points';

export interface AccessiblePost {
  id: string;
  authorId: string;
  createdAt: string;
}

export interface PostAccessResult {
  ok: boolean;
  post: AccessiblePost | null;
  status: number;
  error: string | null;
}

/**
 * Central authorization check for feed interactions: the post must exist and
 * not be archived, neither side may block the other, and private authors only
 * expose content to the author and accepted followers.
 */
export async function loadAccessiblePost(
  admin: SupabaseAdmin,
  postId: string,
  viewerId: string,
): Promise<PostAccessResult> {
  const { data: post, error } = await admin
    .from('posts')
    .select('id, author_id, user_id, created_at, is_archived')
    .eq('id', postId)
    .maybeSingle();

  if (error) throw error;
  if (!post || post.is_archived) return { ok: false, post: null, status: 404, error: 'Post not found' };

  const authorId: string | null = post.author_id || post.user_id;
  if (!authorId) return { ok: false, post: null, status: 404, error: 'Post not found' };

  if (authorId === viewerId) {
    return { ok: true, post: { id: post.id, authorId, createdAt: post.created_at }, status: 200, error: null };
  }

  const [blockByViewer, blockByAuthor] = await Promise.all([
    admin.from('user_blocks').select('blocker_id').eq('blocker_id', viewerId).eq('blocked_id', authorId).maybeSingle(),
    admin.from('user_blocks').select('blocker_id').eq('blocker_id', authorId).eq('blocked_id', viewerId).maybeSingle(),
  ]);

  if (blockByViewer.data || blockByAuthor.data) {
    return { ok: false, post: null, status: 403, error: 'This content is not available' };
  }

  const { data: author } = await admin
    .from('profiles')
    .select('is_public')
    .eq('id', authorId)
    .maybeSingle();

  if (author && author.is_public === false) {
    const { data: follow } = await admin
      .from('follows')
      .select('id')
      .eq('follower_id', viewerId)
      .eq('following_id', authorId)
      .maybeSingle();

    if (!follow) {
      return { ok: false, post: null, status: 403, error: 'This content is not available' };
    }
  }

  return { ok: true, post: { id: post.id, authorId, createdAt: post.created_at }, status: 200, error: null };
}
