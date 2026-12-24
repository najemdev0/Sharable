import type { SupabaseAdmin } from '@/lib/feed/server/points';

export async function getBlockedUserIds(admin: SupabaseAdmin, viewerId: string | null): Promise<Set<string>> {
  const blocked = new Set<string>();
  if (!viewerId) return blocked;

  const { data, error } = await admin
    .from('user_blocks')
    .select('blocker_id, blocked_id')
    .or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`)
    .limit(5000);

  if (error) {
    console.error('[visibility] failed to load blocks:', error);
    return blocked;
  }

  for (const row of data ?? []) {
    if (row.blocker_id === viewerId && row.blocked_id) blocked.add(row.blocked_id);
    else if (row.blocked_id === viewerId && row.blocker_id) blocked.add(row.blocker_id);
  }

  return blocked;
}

export async function getFollowingIds(admin: SupabaseAdmin, viewerId: string | null): Promise<Set<string>> {
  const following = new Set<string>();
  if (!viewerId) return following;

  const { data, error } = await admin
    .from('follows')
    .select('following_id')
    .eq('follower_id', viewerId)
    .limit(5000);

  if (error) {
    console.error('[visibility] failed to load follows:', error);
    return following;
  }

  for (const row of data ?? []) {
    if (row.following_id) following.add(row.following_id);
  }

  return following;
}

export async function isBlockedBetween(admin: SupabaseAdmin, viewerId: string | null, authorId: string): Promise<boolean> {
  if (!viewerId || viewerId === authorId) return false;
  const { data, error } = await admin
    .from('user_blocks')
    .select('blocker_id')
    .or(
      `and(blocker_id.eq.${viewerId},blocked_id.eq.${authorId}),and(blocker_id.eq.${authorId},blocked_id.eq.${viewerId})`
    )
    .limit(1);

  if (error) {
    console.error('[visibility] failed to check blocks:', error);
    return false;
  }
  return Boolean(data && data.length > 0);
}

export async function canViewAuthorPosts(
  admin: SupabaseAdmin,
  viewerId: string | null,
  author: { id: string; is_public?: boolean | null },
  blocks?: Set<string>,
  following?: Set<string>,
): Promise<boolean> {
  if (author.is_public !== false) return true;
  if (!viewerId) return false;
  if (viewerId === author.id) return true;

  const blockedSet = blocks ?? (await getBlockedUserIds(admin, viewerId));
  if (blockedSet.has(author.id)) return false;

  const followingSet = following ?? (await getFollowingIds(admin, viewerId));
  return followingSet.has(author.id);
}

function getPostAuthor(post: Record<string, any>): { id: string; is_public?: boolean | null } | null {
  const raw = post.user ?? post.author ?? post.profiles;
  const author = Array.isArray(raw) ? raw[0] : raw;
  if (!author?.id) return null;
  return author;
}

export async function filterVisiblePosts<T extends Record<string, any>>(
  admin: SupabaseAdmin,
  viewerId: string | null,
  posts: T[],
): Promise<T[]> {
  if (posts.length === 0) return posts;

  const [blocks, following] = await Promise.all([
    getBlockedUserIds(admin, viewerId),
    getFollowingIds(admin, viewerId),
  ]);

  const visible: T[] = [];
  for (const post of posts) {
    const author = getPostAuthor(post);
    if (!author) {
      visible.push(post);
      continue;
    }
    if (blocks.has(author.id)) continue;
    if (author.is_public === false && viewerId !== author.id && !following.has(author.id)) continue;
    visible.push(post);
  }
  return visible;
}
