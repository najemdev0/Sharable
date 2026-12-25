'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { getCachedHomeFeed, setCachedHomeFeed } from '@/lib/feed/client-cache';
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
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';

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
  const [readyFeedMode, setReadyFeedMode] = useState<'explore' | 'following' | null>(null);
  const forceRefreshOnLoadRef = useRef(
    typeof window !== 'undefined' &&
      (window.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload',
  );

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
      setReadyFeedMode(feedMode);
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

  useEffect(() => {
    if (!currentUser?.id || readyFeedMode !== feedMode) return;
    void setCachedHomeFeed(currentUser.id, feedMode, { posts, cursor, hasMore });
  }, [currentUser, feedMode, readyFeedMode, posts, cursor, hasMore]);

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

  const fetchPosts = useCallback(async (
    currentCursor: string | null,
    mode: typeof feedMode,
    isLoadMore: boolean = false,
    forceRefresh: boolean = false,
  ) => {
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

      if (!isLoadMore) {
        const localFeed = await getCachedHomeFeed(user.id, mode);
        if (localFeed) {
          setPosts(localFeed.posts as Post[]);
          setCursor(localFeed.cursor);
          setHasMore(localFeed.hasMore);
          setReadyFeedMode(mode);
          setLoading(false);
          if (!forceRefresh) return;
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
      setReadyFeedMode(mode);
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
    const forceRefresh = forceRefreshOnLoadRef.current;
    forceRefreshOnLoadRef.current = false;
    const cachedState = cache.getCached<HomePageState>(getCacheKey(feedMode));
    const hasLoadedCachedFeed = Boolean(cachedState && (cachedState.posts.length > 0 || !cachedState.hasMore));
    if (!forceRefresh && hasLoadedCachedFeed) return;
    fetchPosts(null, feedMode, false, forceRefresh);
  }, [feedMode, fetchPosts, cache]);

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
    <div className="flex min-h-screen flex-col bg-background md:h-[calc(100dvh-5rem)] md:min-h-0 md:overflow-hidden">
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
              setReadyFeedMode(null);
            }
          }} 
        />
      )}

      <main className="w-full flex-1 pt-16 md:h-full md:min-h-0 md:overflow-hidden md:pt-0">
        <ResizablePanelGroup
          direction="horizontal"
          className="h-auto w-full md:h-full md:min-h-0 md:overflow-hidden"
        >
          <ResizablePanel defaultSize={60} minSize={30} maxSize={80} className="min-w-0 md:min-h-0">
            <section className="min-w-0 md:h-full md:overflow-y-auto md:overscroll-y-contain md:px-6 lg:px-8">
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
                onFollowChange={(userId, isFollowing) => {
                  setFollowingIds((previous) => {
                    const next = new Set(previous);
                    if (isFollowing) next.add(userId);
                    else next.delete(userId);
                    return next;
                  });
                }}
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
          </ResizablePanel>

          <ResizableHandle
            withHandle
            aria-label="Resize home feed and profile panes"
            className="hidden w-px shrink-0 cursor-col-resize bg-border transition-colors hover:bg-foreground/60 md:flex"
          />

          <ResizablePanel defaultSize={40} minSize={20} maxSize={70} className="hidden min-w-0 overflow-hidden md:flex">
            <iframe
              src="/profile?embedded=home-profile"
              title="Your profile page"
              loading="lazy"
              allow="camera; clipboard-read; clipboard-write"
              className="h-full min-h-0 w-full border-0 bg-background"
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </main>

      <BottomNav />
    </div>
  );
}
