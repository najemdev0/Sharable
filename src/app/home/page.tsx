'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { resolveAvatarSrc } from '@/lib/avatar';
import { PostCard } from '@/components/PostCard';
import { BottomNav } from '@/components/BottomNav';
import { Menu, Share2, Settings, UserCircle, Plus } from 'lucide-react';
import { MainMenu } from '@/components/MainMenu';
import { Loader } from '@/components/ui/loader';
import { PostSkeleton } from '@/components/PostSkeleton';
import { toast } from 'sonner';
import Link from 'next/link';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { useCache } from '@/providers/CacheProvider';

type UserPostStatus = {
  liked: Set<string>;
  reposted: Set<string>;
  saved: Set<string>;
};

const PAGE_SIZE = 10;

type Post = {
  id: string;
  content: string;
  media_url: string | null;
  media_type: string | null;
  user: { id: string; full_name: string; username: string; avatar_url: string | null; identity_tag?: string | null };
  user_id?: string;
  community?: { id: string; name: string };
  created_at: string;
  is_community_post?: boolean;
  isFollower?: boolean;
  [key: string]: unknown;
};

type Profile = {
  id: string;
  full_name: string | null;
  username: string;
  avatar_url: string | null;
  cover_url?: string | null;
  bio?: string | null;
  description?: string | null;
  account_type?: string | null;
  identity_tag?: string | null;
  [key: string]: unknown;
};

type HomePageState = {
  posts: Post[];
  cursor: string | null;
  hasMore: boolean;
  feedMode: 'explore' | 'following';
  profile: Profile | null;
  currentUser: { id: string } | null;
  currentUserProfile: { full_name: string; avatar_url: string; username?: string } | null;
  userPostStatus: UserPostStatus;
  followingIds: Set<string>;
};

export default function HomePage() {
  const router = useRouter();
  const cache = useCache();
  
  useScrollRestoration();

  const getCacheKey = (mode: string) => `home_page_state:${mode}`;
  
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [cursor, setCursor] = useState<string | null>(null);
  const [mainMenuOpen, setMainMenuOpen] = useState(false);
  const [feedMode, setFeedMode] = useState<'explore' | 'following'>('explore');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [currentUser, setCurrentUser] = useState<{ id: string } | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<{ full_name: string; avatar_url: string; username?: string } | null>(null);
  const [userPostStatus, setUserPostStatus] = useState<UserPostStatus>({ liked: new Set(), reposted: new Set(), saved: new Set() });
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [visibleIndices, setVisibleIndices] = useState<Set<number>>(new Set([0, 1, 2]));
  const postRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const observer = useRef<IntersectionObserver | null>(null);
  const visibilityObserver = useRef<IntersectionObserver | null>(null);
  const initialFetchRef = useRef<string | null>(null);

  useEffect(() => {
    const cacheKey = getCacheKey(feedMode);
    const cachedState = cache.getCached<HomePageState>(cacheKey);
    
    if (cachedState) {
      setPosts(cachedState.posts);
      setCursor(cachedState.cursor ?? null);
      setHasMore(cachedState.hasMore);
      setProfile(cachedState.profile);
      setCurrentUser(cachedState.currentUser);
      setCurrentUserProfile(cachedState.currentUserProfile);
      setUserPostStatus(cachedState.userPostStatus);
      setFollowingIds(cachedState.followingIds);
      setLoading(false);
    }
  }, [feedMode, cache]);

  useEffect(() => {
    const cacheKey = getCacheKey(feedMode);
    const state: HomePageState = {
      posts,
      cursor,
      hasMore,
      feedMode,
      profile,
      currentUser,
      currentUserProfile,
      userPostStatus,
      followingIds,
    };
    cache.setCached(cacheKey, state);
  }, [posts, cursor, hasMore, feedMode, profile, currentUser, currentUserProfile, userPostStatus, followingIds, cache]);

  const handleDeletePost = (postId: string) => {
    setPosts(prev => prev.filter(p => p.id !== postId));
  };

  useEffect(() => {
    visibilityObserver.current = new IntersectionObserver(
      (entries) => {
        setVisibleIndices(prev => {
          const next = new Set(prev);
          entries.forEach(entry => {
            const idx = parseInt((entry.target as HTMLElement).dataset.postIndex || '-1', 10);
            if (idx === -1) return;
            if (entry.isIntersecting) {
              next.add(idx);
            }
          });
          return next;
        });
      },
      { rootMargin: '200px 0px' }
    );

    postRefs.current.forEach((node) => {
      visibilityObserver.current?.observe(node);
    });

    return () => visibilityObserver.current?.disconnect();
  }, []);

  const fetchPosts = useCallback(async (currentCursor: string | null, mode: typeof feedMode, isLoadMore: boolean = false) => {
    if (!isLoadMore) setLoading(true);
    else setLoadingMore(true);

    try {
      let { data: { user } } = await supabase.auth.getUser();

      // Login uses the app's httpOnly JWT cookie, not a browser Supabase session.
      // Fall back to the app session endpoint so home does not keep retrying forever.
      if (!user) {
        const sessionResponse = await fetch('/api/auth/session', { cache: 'no-store' });
        if (sessionResponse.ok) {
          const sessionData = await sessionResponse.json();
          if (sessionData.user?.id) {
            user = { id: sessionData.user.id } as typeof user;
          }
        }
      }

      if (!user) {
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      setCurrentUser((previous) => previous ?? user);

      if (user && !isLoadMore) {
        const [profileRes, followsRes] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
          supabase.from('follows').select('following_id').eq('follower_id', user.id),
        ]);
        if (profileRes.data) {
          setProfile(profileRes.data);
          setCurrentUserProfile({
            full_name: profileRes.data.full_name || '',
            avatar_url: profileRes.data.avatar_url || '',
            username: profileRes.data.username || '',
          });
        } else {
          const sessionProfile = (user as { profile?: { full_name?: string; avatar_url?: string; username?: string } }).profile;
          if (sessionProfile) {
            setCurrentUserProfile({
              full_name: sessionProfile.full_name || '',
              avatar_url: sessionProfile.avatar_url || '',
              username: sessionProfile.username || '',
            });
          }
        }
        if (followsRes.data) {
          setFollowingIds(new Set(followsRes.data.map((f: any) => f.following_id)));
        }
      }

      // Hybrid feed (explore) and following feed are ranked server-side by the
      // feed algorithm and returned as cursor-paginated pages.
      const params = new URLSearchParams({
        mode: mode === 'following' ? 'following' : 'hybrid',
        limit: String(PAGE_SIZE),
      });
      if (currentCursor) params.set('cursor', currentCursor);

      const feedResponse = await fetch(`/api/feed?${params.toString()}`, { cache: 'no-store' });
      if (!feedResponse.ok) throw new Error(`Feed request failed (${feedResponse.status})`);
      const feedPayload = await feedResponse.json();
      const fetchedPosts: Post[] = Array.isArray(feedPayload.posts) ? feedPayload.posts : [];

      if (isLoadMore) {
        setPosts(prev => {
          const existingIds = new Set(prev.map(p => p.id));
          return [...prev, ...fetchedPosts.filter(p => !existingIds.has(p.id))];
        });
      } else {
        setPosts(fetchedPosts);
      }

      setCursor(typeof feedPayload.nextCursor === 'string' ? feedPayload.nextCursor : null);
      setHasMore(Boolean(feedPayload.nextCursor));
    } catch (error) {
      console.error('Error fetching posts:', error);
      toast.error('Failed to load posts');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (initialFetchRef.current === feedMode) return;
    initialFetchRef.current = feedMode;
    fetchPosts(null, feedMode, false);
  }, [feedMode, fetchPosts]);

  const handleLoadMore = useCallback(() => {
    if (!loading && !loadingMore && hasMore && cursor) {
      fetchPosts(cursor, feedMode, true);
    }
  }, [loading, loadingMore, hasMore, cursor, feedMode, fetchPosts]);

  const lastPostRef = useCallback((node: HTMLDivElement | null) => {
    if (observer.current) observer.current.disconnect();

    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMore && !loading && !loadingMore) {
        handleLoadMore();
      }
    });

    if (node) observer.current.observe(node);
  }, [hasMore, loading, loadingMore, handleLoadMore]);

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <header className="fixed top-0 left-0 right-0 z-40 bg-background border-b border-black/5 dark:border-white/5 md:hidden">
        <div className="flex items-center justify-between px-4 h-16">
          <button
            onClick={() => setMainMenuOpen(true)}
            aria-label="Open menu"
            className="p-2 hover:bg-accent rounded-lg transition-colors"
          >
            <Menu size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
          </button>
          <div className="flex items-center gap-2">
            <Share2 size={24} strokeWidth={2} className="text-zinc-500 dark:text-zinc-400" />
          </div>
          <button
            onClick={() => router.push('/settings')}
            aria-label="Open settings"
            className="p-2 hover:bg-accent rounded-lg transition-colors"
          >
            <Settings size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
          </button>
        </div>
      </header>



      {mainMenuOpen && (
        <MainMenu 
          open={mainMenuOpen} 
          onClose={() => setMainMenuOpen(false)} 
          avatarSrc={resolveAvatarSrc(currentUserProfile?.avatar_url)} 
          feedMode={feedMode} 
          onFeedModeChange={(mode) => {
            if (mode === 'explore' || mode === 'following') {
              setFeedMode(mode);
              setCursor(null);
              setHasMore(true);
              setPosts([]);
            }
          }} 
        />
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 pt-16 md:pt-0">
        <div className="grid w-full grid-cols-1 md:grid-cols-[minmax(0,7fr)_minmax(0,3fr)] md:gap-6 md:px-6 lg:px-8">
          <section className="min-w-0">
        {/* Post create shortcut */}
        <div className="h-16 flex items-center gap-3 px-4 bg-background border-b border-black/5 dark:border-white/5">
          {resolveAvatarSrc(currentUserProfile?.avatar_url) ? (
            <img src={resolveAvatarSrc(currentUserProfile?.avatar_url) || ''} alt="Profile" className="shrink-0 w-10 h-10 rounded-full object-cover" />
          ) : (
            <div className="shrink-0 w-10 h-10 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center">
              <UserCircle size={28} strokeWidth={1} className="text-zinc-500 dark:text-zinc-400" />
            </div>
          )}
          <Link
            href="/create/post"
            className="flex-1 flex items-center justify-between h-11 bg-zinc-100 dark:bg-zinc-900 rounded-full px-4 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-all"
          >
            <span className="text-sm font-medium text-zinc-500 dark:text-zinc-400 truncate">Anything sharable today?</span>
            <Plus size={18} className="text-zinc-500 dark:text-zinc-400 shrink-0 ml-2" />
          </Link>
        </div>
        <div className="divide-y divide-border mt-0">
          {posts.map((post, index) => (
            <div
              key={post.id}
              data-post-index={index}
              ref={(node) => {
                if (index === posts.length - 1) lastPostRef(node);
                if (node) {
                  postRefs.current.set(index, node);
                  visibilityObserver.current?.observe(node);
                } else {
                  postRefs.current.delete(index);
                }
              }}
            >
              <PostCard
                {...post}
                onDelete={handleDeletePost}
                onHide={handleDeletePost}
                avatarSize={40}
                isFollower={post.user_id ? followingIds.has(post.user_id) : false}
                currentUserId={currentUser?.id ?? null}
                currentUserProfile={currentUserProfile}
                initialLiked={userPostStatus.liked.has(post.id)}
                initialReposted={userPostStatus.reposted.has(post.id)}
                initialSaved={userPostStatus.saved.has(post.id)}
                isVisible={visibleIndices.has(index)}
              />
            </div>
          ))}
        </div>

        {loading && (
          <div className="flex flex-col">
            {[...Array(5)].map((_, i) => (
              <PostSkeleton key={`skeleton-${i}`} />
            ))}
          </div>
        )}

        {!loading && loadingMore && (
          <div className="py-4">
            <Loader />
          </div>
        )}

        {!loading && !loadingMore && posts.length === 0 && (
          <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
            <div className="w-16 h-16 bg-zinc-100 dark:bg-zinc-900 rounded-full flex items-center justify-center mb-4">
              <span className="text-2xl">📭</span>
            </div>
            <h3 className="text-xl font-bold mb-2">No posts yet</h3>
            <p className="text-zinc-500 max-w-[240px]">Be the first to share something with the world!</p>
          </div>
        )}

        {!hasMore && posts.length > 0 && (
          <div className="py-12 text-center text-zinc-500 text-sm font-medium">
            You're all caught up!
          </div>
        )}
          </section>

          <aside className="hidden min-w-0 md:block">
            <section className="sticky top-24 mt-6 overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
              <div className="h-20 bg-gradient-to-br from-zinc-200 via-zinc-100 to-stone-200 dark:from-zinc-900 dark:via-zinc-800 dark:to-neutral-900">
                {profile?.cover_url && (
                  <img
                    src={`/api/media/covers/${profile.cover_url}`}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="-mt-10 px-5 pb-5">
                <div className="flex justify-center">
                  <Link
                    href="/profile"
                    aria-label="Open your profile"
                    className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-background bg-zinc-100 dark:bg-zinc-900"
                  >
                    {resolveAvatarSrc(profile?.avatar_url || currentUserProfile?.avatar_url) ? (
                      <img
                        src={resolveAvatarSrc(profile?.avatar_url || currentUserProfile?.avatar_url) || ''}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserCircle size={48} strokeWidth={1} className="text-zinc-500 dark:text-zinc-400" />
                    )}
                  </Link>
                </div>
                <div className="mt-3 text-center">
                  <h2 className="truncate text-base font-bold text-foreground">
                    {profile?.full_name || currentUserProfile?.full_name || profile?.username || 'Your profile'}
                  </h2>
                  {(profile?.username || currentUserProfile?.username) && (
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">
                      @{profile?.username || currentUserProfile?.username}
                    </p>
                  )}
                </div>
                {(profile?.bio || profile?.description) && (
                  <p className="mt-4 line-clamp-3 text-center text-sm leading-relaxed text-muted-foreground">
                    {profile?.account_type === 'brand' ? profile.description : profile?.bio || profile?.description}
                  </p>
                )}
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <Link
                    href="/profile"
                    className="flex h-10 items-center justify-center rounded-full bg-muted px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/70"
                  >
                    View profile
                  </Link>
                  <Link
                    href="/profile/edit"
                    className="flex h-10 items-center justify-center rounded-full border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    Edit profile
                  </Link>
                </div>
              </div>
            </section>
          </aside>
        </div>
      </main>

      <BottomNav />
    </div>
  );
}
