import { getFeedConfig } from '../config';
import { awardPostCreatedPoints, type SupabaseAdmin } from './points';

export type DistributionStage = 1 | 2 | 3;

export interface PostForDistribution {
  id: string;
  authorId: string;
  createdAt: string;
}

const UNIQUE_VIOLATION = '23505';

function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

async function fetchFollowerIds(admin: SupabaseAdmin, authorId: string): Promise<Set<string>> {
  const { data, error } = await admin
    .from('follows')
    .select('follower_id')
    .eq('following_id', authorId)
    .limit(5000);
  if (error) throw error;
  return new Set<string>((data ?? []).map((row: any) => row.follower_id).filter(Boolean));
}

async function fetchBlockedCounterparts(admin: SupabaseAdmin, authorId: string): Promise<Set<string>> {
  const [blockedByAuthor, blockingAuthor] = await Promise.all([
    admin.from('user_blocks').select('blocked_id').eq('blocker_id', authorId).limit(5000),
    admin.from('user_blocks').select('blocker_id').eq('blocked_id', authorId).limit(5000),
  ]);
  const result = new Set<string>();
  for (const row of blockedByAuthor.data ?? []) if (row.blocked_id) result.add(row.blocked_id);
  for (const row of blockingAuthor.data ?? []) if (row.blocker_id) result.add(row.blocker_id);
  return result;
}

async function fetchRecipientLoads(admin: SupabaseAdmin, sinceIso: string): Promise<Map<string, number>> {
  const { data, error } = await admin.rpc('feed_recipient_loads', { p_since: sinceIso });
  if (error) throw error;
  const loads = new Map<string, number>();
  for (const row of (data ?? []) as Array<{ recipient_id: string; distribution_count: number }>) {
    loads.set(row.recipient_id, Number(row.distribution_count) || 0);
  }
  return loads;
}

/**
 * Distributes one stage of the initial boost to new unique recipients.
 * - Followers and non-followers are both included (roughly half each).
 * - Private authors only reach their followers.
 * - Blocked relationships are excluded on both sides.
 * - Recipients with fewer recent distributions and a deterministic hash order
 *   are preferred so distribution spreads fairly across the audience.
 */
export async function distributeStage(
  admin: SupabaseAdmin,
  post: PostForDistribution,
  stage: DistributionStage,
): Promise<number> {
  const config = getFeedConfig();
  const stageDef = config.distribution.stages.find((entry) => entry.stage === stage);
  if (!stageDef) return 0;

  const { data: author, error: authorError } = await admin
    .from('profiles')
    .select('id, is_public')
    .eq('id', post.authorId)
    .maybeSingle();
  if (authorError) throw authorError;
  if (!author) return 0;

  const [existingRes, followers, blocked, loads] = await Promise.all([
    admin.from('feed_distributions').select('recipient_id').eq('post_id', post.id).limit(5000),
    fetchFollowerIds(admin, post.authorId),
    fetchBlockedCounterparts(admin, post.authorId),
    fetchRecipientLoads(admin, new Date(Date.now() - config.distribution.recentLoadWindowDays * 86_400_000).toISOString()),
  ]);
  if (existingRes.error) throw existingRes.error;

  const existing = new Set<string>((existingRes.data ?? []).map((row: any) => row.recipient_id));
  const remainingTarget = config.distribution.targetUniqueUsers - existing.size;
  if (remainingTarget <= 0) return 0;

  let eligibleIds: string[];
  if (author.is_public === false) {
    // Private accounts: initial distribution never leaves the follower graph.
    eligibleIds = Array.from(followers);
  } else {
    const { data: profiles, error: profilesError } = await admin
      .from('profiles')
      .select('id')
      .neq('id', post.authorId)
      .limit(5000);
    if (profilesError) throw profilesError;
    eligibleIds = (profiles ?? []).map((row: any) => row.id).filter(Boolean);
  }

  const compareRecipients = (a: string, b: string): number => {
    const loadDiff = (loads.get(a) ?? 0) - (loads.get(b) ?? 0);
    if (loadDiff !== 0) return loadDiff;
    const hashDiff = stableHash(`${post.id}:${a}`) - stableHash(`${post.id}:${b}`);
    if (hashDiff !== 0) return hashDiff;
    return a < b ? -1 : a > b ? 1 : 0;
  };

  const isAvailable = (id: string) => id !== post.authorId && !existing.has(id) && !blocked.has(id);

  const followerPool = eligibleIds.filter((id) => followers.has(id) && isAvailable(id)).sort(compareRecipients);
  const nonFollowerPool = eligibleIds.filter((id) => !followers.has(id) && isAvailable(id)).sort(compareRecipients);

  const toSelect = Math.min(stageDef.quota, remainingTarget);
  const followerShare = Math.min(followerPool.length, Math.ceil(toSelect / 2));

  const selected: string[] = followerPool.slice(0, followerShare);
  selected.push(...nonFollowerPool.slice(0, toSelect - selected.length));
  if (selected.length < toSelect) {
    selected.push(...followerPool.slice(followerShare, followerShare + (toSelect - selected.length)));
  }

  if (selected.length === 0) return 0;

  const rows = selected.map((recipientId) => ({
    post_id: post.id,
    recipient_id: recipientId,
    stage,
    delivery_status: 'delivered',
  }));

  const { data: inserted, error: insertError } = await admin
    .from('feed_distributions')
    .upsert(rows, { onConflict: 'post_id,recipient_id', ignoreDuplicates: true })
    .select('id');

  if (insertError) {
    if (insertError.code === UNIQUE_VIOLATION) return 0;
    throw insertError;
  }

  return inserted?.length ?? 0;
}

export interface BoostInitializationResult {
  pointsAwarded: boolean;
  recipientsDistributed: number;
  reason?: 'private_account';
}

/**
 * Called right after a post is published: awards the 100-point boost event
 * and runs stage 1 (20 unique recipients). Private accounts do not receive an
 * initial boost because their posts must never be distributed to non-followers.
 */
export async function initializePostBoost(
  admin: SupabaseAdmin,
  post: PostForDistribution,
): Promise<BoostInitializationResult> {
  const { data: author, error } = await admin
    .from('profiles')
    .select('is_public')
    .eq('id', post.authorId)
    .maybeSingle();
  if (error) throw error;

  if (author && author.is_public === false) {
    return { pointsAwarded: false, recipientsDistributed: 0, reason: 'private_account' };
  }

  const award = await awardPostCreatedPoints(admin, post.id, post.authorId);
  const recipientsDistributed = await distributeStage(admin, post, 1);
  return { pointsAwarded: award.awarded, recipientsDistributed };
}

/**
 * Opportunistically advances staged initial distribution for recent posts.
 * Stages fire at publish, +20 minutes and +40 minutes regardless of early
 * engagement. Safe to call repeatedly: unique constraints and the existing
 * recipient set prevent duplicate deliveries.
 */
export async function runPendingInitialDistribution(
  admin: SupabaseAdmin,
  nowMs: number = Date.now(),
  maxPosts = 3,
): Promise<number> {
  const config = getFeedConfig();
  const lookbackMs = 24 * 3_600_000;

  const { data: posts, error: postsError } = await admin
    .from('posts')
    .select('id, author_id, user_id, created_at, is_archived, author:profiles!posts_author_id_fkey(is_public)')
    .eq('is_archived', false)
    .gte('created_at', new Date(nowMs - lookbackMs).toISOString())
    .order('created_at', { ascending: true })
    .limit(100);
  if (postsError) throw postsError;
  if (!posts || posts.length === 0) return 0;

  const publicPosts = posts.filter((post: any) => {
    const author = Array.isArray(post.author) ? post.author[0] : post.author;
    return !author || author.is_public !== false;
  });
  if (publicPosts.length === 0) return 0;

  const postIds = publicPosts.map((post: any) => post.id);
  const { data: summaries, error: summaryError } = await admin.rpc('feed_distribution_summary', {
    p_post_ids: postIds,
  });
  if (summaryError) throw summaryError;

  const summaryByPost = new Map<string, { total: number; maxStage: number }>();
  for (const row of (summaries ?? []) as Array<{ post_id: string; total_distributed: number; max_stage: number }>) {
    summaryByPost.set(row.post_id, { total: Number(row.total_distributed) || 0, maxStage: Number(row.max_stage) || 0 });
  }

  let processed = 0;

  for (const post of publicPosts) {
    if (processed >= maxPosts) break;
    const authorId: string | null = post.author_id || post.user_id;
    if (!authorId) continue;

    const summary = summaryByPost.get(post.id) ?? { total: 0, maxStage: 0 };
    if (summary.total >= config.distribution.targetUniqueUsers) continue;

    const ageMinutes = Math.max(0, (nowMs - new Date(post.created_at).getTime()) / 60_000);

    let dueStage = 0;
    let dueCumulative = 0;
    for (const stageDef of config.distribution.stages) {
      if (ageMinutes >= stageDef.triggerMinutes) {
        dueStage = stageDef.stage;
        dueCumulative += stageDef.quota;
      }
    }
    if (dueStage === 0 || summary.total >= dueCumulative) continue;

    const postForDistribution: PostForDistribution = {
      id: post.id,
      authorId,
      createdAt: post.created_at,
    };

    try {
      for (let stage = Math.min(3, summary.maxStage + 1); stage <= dueStage; stage += 1) {
        await distributeStage(admin, postForDistribution, stage as DistributionStage);
      }
      processed += 1;
    } catch (error) {
      console.error('[feed/distribution] failed to advance post', post.id, error);
    }
  }

  return processed;
}
