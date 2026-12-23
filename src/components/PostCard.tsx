'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Heart, MessageCircle, MoreVertical, Trash2, Copy, Pencil, Play, Send, X } from 'lucide-react';
import { Loader } from '@/components/ui/loader';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import Link from 'next/link';
import { MentionText } from '@/components/MentionText';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { Drawer, DrawerContent } from '@/components/ui/drawer';
import { usePostDisplay } from '@/components/PostDisplayProvider';
import { formatPostDisplayName, isPostDisplayMode, type PostDisplayMode } from '@/lib/post-display';

// Global video manager — only one video plays at a time across all PostCards
const videoManager = {
  currentVideo: null as HTMLVideoElement | null,
  register(video: HTMLVideoElement) {
    if (this.currentVideo && this.currentVideo !== video) {
      this.currentVideo.pause();
    }
    this.currentVideo = video;
  },
  unregister(video: HTMLVideoElement) {
    if (this.currentVideo === video) this.currentVideo = null;
  },
};

// Media is served through our authenticated proxy — never expose raw Supabase storage URLs
const MEDIA_PROXY_BASE = '/api/media';

interface PostCardProps {
  id: string;
  user_id?: string;
  post_number?: number;
  slug?: string;
  user: {
    full_name: string;
    avatar_url?: string | null;
    username?: string;
    identity_tag?: string | null;
    post_display_mode?: string | null;
  };
  content: string;
  media_url?: string | null;
  media_type?: string | null;
  media_urls?: string[];
  media_types?: string[];
  likes_count?: number;
  comments_count?: number;
  reposts_count?: number;
  views_count?: number;
  reposted_id?: string;
  original_post?: any;
  created_at?: string;
  onDelete?: (postId: string) => void;
  avatarSize?: number;
  isNested?: boolean;
  community?: { id: string; name: string };
  is_community_post?: boolean;
  isFollower?: boolean;
  currentUserId?: string | null;
  currentUserProfile?: { full_name: string; avatar_url: string; username?: string } | null;
  initialLiked?: boolean;
  initialReposted?: boolean;
  initialSaved?: boolean;
  isVisible?: boolean;
  location_name?: string | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
}

interface CommentAuthor {
  full_name: string | null;
  avatar_url?: string | null;
  username?: string | null;
}

interface Comment {
  id: string;
  content: string;
  created_at: string;
  author_id: string;
  author: CommentAuthor | null;
}

// A video that only loads when src is set, and pauses other playing videos
function LazyVideo({ src, className, controls, isSingle }: {
  src: string;
  className?: string;
  controls?: boolean;
  isSingle?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [metaLoaded, setMetaLoaded] = useState(false);

  const handlePlay = useCallback(() => {
    if (ref.current) videoManager.register(ref.current);
  }, []);

  useEffect(() => {
    return () => {
      if (ref.current) videoManager.unregister(ref.current);
    };
  }, []);

  if (!src) {
    return (
      <div className={`${className} bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center ${isSingle ? 'aspect-video' : ''}`}>
        <Play className="w-10 h-10 text-zinc-400" />
      </div>
    );
  }

  return (
    <div className={isSingle ? 'w-full' : 'w-full h-full'}>
      {isSingle && !metaLoaded && (
        <div className="w-full aspect-video bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center">
          <Play className="w-10 h-10 text-zinc-400" />
        </div>
      )}
      <video
        ref={ref}
        src={src}
        className={`${className} ${isSingle && !metaLoaded ? 'hidden' : ''}`}
        controls={controls}
        preload="metadata"
        playsInline
        onPlay={handlePlay}
        onLoadedMetadata={() => setMetaLoaded(true)}
      />
    </div>
  );
}

// Standalone grid cell — must be outside PostCard to avoid React remount-on-render bug
function MediaGridCell({
  url,
  type,
  index,
  overlay,
  isVisible,
  isSingle,
}: {
  url: string;
  type: string;
  index: number;
  overlay?: number;
  isVisible: boolean;
  isSingle?: boolean;
}) {
  return (
    <div className={`relative overflow-hidden bg-zinc-100 dark:bg-zinc-900 w-full ${isSingle ? 'h-auto' : 'h-full'}`}>
      {type === 'video' ? (
        <LazyVideo
          src={isVisible ? url : ''}
          className={`w-full ${isSingle ? 'h-auto' : 'h-full object-cover'}`}
          controls={isSingle}
          isSingle={isSingle}
        />
      ) : (
        <img
          src={url}
          alt={`Post media ${index + 1}`}
          className={`w-full ${isSingle ? 'h-auto object-contain' : 'h-full object-cover'}`}
          loading="lazy"
          onError={(e) => {
            const img = e.target as HTMLImageElement;
            if (!img.dataset.retried) { img.dataset.retried = '1'; const s = img.src; img.src = ''; img.src = s; }
          }}
        />
      )}
      {overlay && overlay > 0 ? (
        <div className="absolute inset-0 bg-black/55 flex items-center justify-center pointer-events-none">
          <span className="text-white font-bold text-2xl">+{overlay}</span>
        </div>
      ) : (
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors pointer-events-none" />
      )}
    </div>
  );
}

export function PostCard({
  id,
  user_id,
  user,
  content,
  media_url,
  media_type,
  media_urls = [],
  media_types = [],
  likes_count: initialLikes = 0,
  comments_count: initialComments = 0,
  onDelete,
  avatarSize = 40,
  isNested = false,
  isFollower = false,
  currentUserId: propCurrentUserId,
  currentUserProfile: propCurrentUserProfile,
  initialLiked = false,
  isVisible = true,
}: PostCardProps) {
  const { mode: currentUserDisplayMode } = usePostDisplay();

  const toProxyUrl = (url: string): string => {
    if (!url) return url;
    if (url.startsWith('/api/media/')) return url;
    const match = url.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)/);
    if (match) return `${MEDIA_PROXY_BASE}/${match[1]}/${match[2]}`;
    if (!url.startsWith('http')) return `${MEDIA_PROXY_BASE}/${url}`;
    return url;
  };

  const rawMediaUrls = (media_urls && media_urls.length > 0) ? media_urls : (media_url ? [media_url] : []);
  const finalMediaUrls = rawMediaUrls.map(toProxyUrl);

  const inferType = (url: string): string => {
    if (/\.(mp4|webm|mov|avi)(\?|$)/i.test(url)) return 'video';
    if (/\.(mp3|wav|ogg|aac|flac|m4a)(\?|$)/i.test(url)) return 'audio';
    return 'image';
  };
  const rawTypes = (media_types && media_types.length > 0) ? media_types : (media_type ? [media_type] : []);
  const finalMediaTypes = finalMediaUrls.map((url, i) => rawTypes[i] || inferType(url));

  const displayMediaUrls = finalMediaUrls.slice(0, 3);
  const displayMediaTypes = finalMediaTypes.slice(0, 3);
  const hasMedia = displayMediaUrls.length > 0 && displayMediaUrls[0] !== null && displayMediaUrls[0] !== '';

  const [currentUserId, setCurrentUserId] = useState<string | null>(propCurrentUserId ?? null);
  const [currentUserProfile, setCurrentUserProfile] = useState<{ full_name: string; avatar_url: string; username?: string } | null>(propCurrentUserProfile ?? null);

  const [liked, setLiked] = useState(initialLiked);
  const [liking, setLiking] = useState(false);
  const [likesCount, setLikesCount] = useState(initialLikes);
  const [commentsCount, setCommentsCount] = useState(initialComments);
  const [postContent, setPostContent] = useState(content);
  const [showEdit, setShowEdit] = useState(false);
  const [editContent, setEditContent] = useState(content);
  const [savingEdit, setSavingEdit] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [showPostMenu, setShowPostMenu] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [mentionResults, setMentionResults] = useState<any[]>([]);
  const [showMentions, setShowMentions] = useState(false);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setPostContent(content); setEditContent(content); }, [content]);
  useEffect(() => { setLikesCount(initialLikes); }, [initialLikes]);
  useEffect(() => { setCommentsCount(initialComments); }, [initialComments]);

  // Resolve the signed-in user when the parent did not provide one
  useEffect(() => {
    if (currentUserId && currentUserProfile) return;
    let active = true;
    supabase.auth.getUser().then(async ({ data }) => {
      if (!active || !data.user?.id) return;
      if (!currentUserId) setCurrentUserId(data.user.id);
      if (!currentUserProfile) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('full_name, avatar_url, username')
          .eq('id', data.user.id)
          .maybeSingle();
        if (active && profile) setCurrentUserProfile(profile);
      }
    });
    return () => { active = false; };
  }, [currentUserId, currentUserProfile]);

  // Load whether the current user already liked this post
  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    supabase
      .from('likes')
      .select('id')
      .eq('profile_id', currentUserId)
      .eq('post_id', id)
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setLiked(Boolean(data));
      });
    return () => { active = false; };
  }, [currentUserId, id]);

  useEffect(() => {
    if (!showPostMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPostMenu(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPostMenu]);

  const handleLike = async () => {
    if (!currentUserId) {
      toast.error('Please login to like posts');
      return;
    }
    if (liking) return;

    const wasLiked = liked;
    const previousCount = likesCount;
    setLiked(!wasLiked);
    setLikesCount(Math.max(0, wasLiked ? previousCount - 1 : previousCount + 1));
    setLiking(true);

    try {
      const response = await fetch(`/api/posts/${id}/like`, {
        method: wasLiked ? 'DELETE' : 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Like request failed');
      const data = await response.json();
      setLiked(Boolean(data.liked));
      if (typeof data.likesCount === 'number') setLikesCount(data.likesCount);
    } catch {
      setLiked(wasLiked);
      setLikesCount(previousCount);
      toast.error('Failed to update like');
    } finally {
      setLiking(false);
    }
  };

  const handleEditPost = async () => {
    const trimmed = editContent.trim();
    if (!currentUserId) return;
    if (!trimmed) {
      toast.error('Post text cannot be empty');
      return;
    }
    if (trimmed === postContent.trim()) {
      setShowEdit(false);
      return;
    }

    setSavingEdit(true);
    try {
      const response = await fetch(`/api/posts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ content: trimmed }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to update post');
      setPostContent(trimmed);
      setShowEdit(false);
      toast.success('Post updated');
    } catch {
      toast.error('Failed to update post');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const response = await fetch(`/api/posts/${id}`, { method: 'DELETE', credentials: 'include' });
      if (!response.ok) throw new Error('Delete failed');
      toast.success('Post deleted');
      onDelete?.(id);
      setShowDeleteConfirm(false);
    } catch {
      toast.error('Failed to delete post');
    } finally {
      setDeleting(false);
    }
  };

  const loadComments = async () => {
    setLoadingComments(true);
    try {
      const { data, error } = await supabase
        .from('comments')
        .select('id, content, created_at, author_id')
        .eq('post_id', id)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const rows = data || [];
      const authorIds = Array.from(new Set(rows.map((row: any) => row.author_id).filter(Boolean)));

      let profilesById: Record<string, CommentAuthor> = {};
      if (authorIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, full_name, avatar_url, username')
          .in('id', authorIds);
        profilesById = (profiles || []).reduce((acc: Record<string, CommentAuthor>, profile: any) => {
          acc[profile.id] = {
            full_name: profile.full_name,
            avatar_url: profile.avatar_url,
            username: profile.username,
          };
          return acc;
        }, {});
      }

      setComments(rows.map((row: any) => ({
        id: row.id,
        content: row.content,
        created_at: row.created_at,
        author_id: row.author_id,
        author: profilesById[row.author_id] || null,
      })));
    } catch {
      toast.error('Failed to load comments');
    } finally {
      setLoadingComments(false);
    }
  };

  const handleOpenComments = () => {
    const next = !showComments;
    setShowComments(next);
    if (next) loadComments();
  };

  const handleCommentChange = async (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setNewComment(value);
    e.target.style.height = 'auto';
    e.target.style.height = `${e.target.scrollHeight}px`;

    const cursorPosition = e.target.selectionStart;
    const textBeforeCursor = value.substring(0, cursorPosition);
    const words = textBeforeCursor.split(/\s/);
    const lastWord = words[words.length - 1];

    if (lastWord.startsWith('@') && lastWord.length > 1) {
      const query = lastWord.substring(1);
      const { data } = await supabase
        .from('profiles')
        .select('username, full_name, avatar_url')
        .ilike('username', `${query}%`)
        .limit(5);
      if (data && data.length > 0) {
        setMentionResults(data);
        setShowMentions(true);
      } else {
        setShowMentions(false);
      }
    } else {
      setShowMentions(false);
    }
  };

  const selectMention = (username: string) => {
    if (!commentInputRef.current) return;
    const cursorPosition = commentInputRef.current.selectionStart;
    const textBeforeCursor = newComment.substring(0, cursorPosition);
    const textAfterCursor = newComment.substring(cursorPosition);
    const words = textBeforeCursor.split(/\s/);
    words[words.length - 1] = `@${username} `;
    setNewComment(words.join(' ') + textAfterCursor);
    setShowMentions(false);
    commentInputRef.current.focus();
  };

  const handleSubmitComment = async () => {
    if (!newComment.trim() || !currentUserId) {
      toast.error('Please enter a comment');
      return;
    }

    setSubmittingComment(true);
    try {
      const response = await fetch('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ postId: id, content: newComment.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to post comment');

      const created = data.comment;
      setComments((prev) => [{
        id: created.id,
        content: created.content,
        created_at: created.created_at,
        author_id: created.author_id,
        author: created.author || currentUserProfile || null,
      }, ...prev]);
      setNewComment('');
      if (typeof data.commentsCount === 'number') setCommentsCount(data.commentsCount);
      else setCommentsCount((prev) => prev + 1);
      toast.success('Comment posted!');
    } catch {
      toast.error('Failed to post comment');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const response = await fetch(`/api/comments/${commentId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Delete failed');
      const data = await response.json();
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      if (typeof data.commentsCount === 'number') setCommentsCount(data.commentsCount);
      else setCommentsCount((prev) => Math.max(0, prev - 1));
      toast.success('Comment deleted');
      setDeletingCommentId(null);
    } catch {
      toast.error('Failed to delete comment');
    }
  };

  const avatarSrc = user.avatar_url
    ? (user.avatar_url.startsWith('http') || user.avatar_url.startsWith('/api/')
        ? user.avatar_url
        : `${MEDIA_PROXY_BASE}/avatars/${user.avatar_url}`)
    : `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.full_name || 'User')}`;

  const authorDisplayMode: PostDisplayMode =
    currentUserId && user_id && currentUserId === user_id
      ? currentUserDisplayMode
      : isPostDisplayMode(user.post_display_mode)
        ? user.post_display_mode
        : 'full_name';
  const authorName = formatPostDisplayName(user, authorDisplayMode);

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) return 'now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h`;
    if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d`;

    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const currentUserAvatar = currentUserProfile?.avatar_url
    ? (currentUserProfile.avatar_url.startsWith('http') || currentUserProfile.avatar_url.startsWith('/api/')
        ? currentUserProfile.avatar_url
        : `${MEDIA_PROXY_BASE}/avatars/${currentUserProfile.avatar_url}`)
    : null;

  return (
    <div className={`flex flex-col ${isNested ? 'bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl mx-4 mb-2 border border-black/5 dark:border-white/5' : 'border-b border-black/5 dark:border-white/5'}`}>
      <div className="flex flex-col p-4 pb-2">
        {/* Header: Avatar, Name, and More button */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 flex-1">
            <Link href={`/${user.username || user_id}`} className="shrink-0">
              <div className="rounded-full overflow-hidden border border-black/5 dark:border-white/10 bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center" style={{ width: avatarSize, height: avatarSize }}>
                <img
                  src={avatarSrc}
                  alt={user.full_name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.full_name || 'User')}`;
                  }}
                />
              </div>
            </Link>
            <div className="flex flex-col gap-1.5 flex-1">
              <div className="flex items-center gap-1.5">
                <Link href={`/${user.username || user_id}`} className="font-bold text-[16px] hover:underline leading-tight">
                  {authorName}
                </Link>
                {user.identity_tag && (
                  <VerifiedBadge identity_tag={user.identity_tag} />
                )}
              </div>
              {isFollower && !isNested && (
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-300 dark:text-zinc-700">•</span>
                  <span className="text-[13px] font-medium text-zinc-400">Following</span>
                </div>
              )}
            </div>
          </div>
          {!isNested && (
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowPostMenu((open) => !open)}
                aria-label="Post options"
                aria-haspopup="menu"
                aria-expanded={showPostMenu}
                className="p-3 text-zinc-400 hover:text-black dark:hover:text-white rounded-full hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                style={{ width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <MoreVertical size={24} strokeWidth={1.5} />
              </button>
              <AnimatePresence>
                {showPostMenu && (
                  <>
                    <div className="fixed inset-0 z-[60]" onClick={() => setShowPostMenu(false)} />
                    <motion.div
                      role="menu"
                      aria-label="Post options"
                      initial={{ opacity: 0, scale: 0.95, y: -6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -6 }}
                      transition={{ duration: 0.12 }}
                      className="absolute right-0 top-full z-[70] w-48 origin-top-right overflow-hidden rounded-2xl border border-black/5 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-zinc-900"
                    >
                      {currentUserId === user_id && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setShowPostMenu(false);
                              setEditContent(postContent);
                              setShowEdit(true);
                            }}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <Pencil size={18} strokeWidth={1.5} />
                            Edit Post
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setShowPostMenu(false);
                              setShowDeleteConfirm(true);
                            }}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-900/20"
                          >
                            <Trash2 size={18} strokeWidth={1.5} />
                            Delete Post
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          navigator.clipboard.writeText(postContent);
                          toast.success('Post text copied');
                          setShowPostMenu(false);
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Copy size={18} strokeWidth={1.5} />
                        Copy Text
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* Content */}
        {postContent && (
          <div className="mb-3">
            <p className="text-[16px] text-zinc-800 dark:text-zinc-200 leading-normal whitespace-pre-wrap break-words">
              <MentionText text={postContent} />
            </p>
          </div>
        )}

        {/* Media */}
        {hasMedia && (
          <div className="mb-3 rounded-2xl overflow-hidden border border-black/5 dark:border-white/10">
            {displayMediaUrls.length === 1 ? (
              <MediaGridCell
                url={displayMediaUrls[0]}
                type={displayMediaTypes[0]}
                index={0}
                isVisible={isVisible}
                isSingle={true}
              />
            ) : displayMediaUrls.length === 2 ? (
              <div className="grid grid-cols-2 gap-[2px]">
                {displayMediaUrls.map((url, index) => (
                  <div key={index} className="relative aspect-square overflow-hidden">
                    <div className="absolute inset-0">
                      <MediaGridCell
                        url={url}
                        type={displayMediaTypes[index]}
                        index={index}
                        isVisible={isVisible}
                        isSingle={false}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-[2px]" style={{ aspectRatio: '1/1' }}>
                <div className="relative overflow-hidden" style={{ height: '100%' }}>
                  <div className="absolute inset-0">
                    <MediaGridCell
                      url={displayMediaUrls[0]}
                      type={displayMediaTypes[0]}
                      index={0}
                      isVisible={isVisible}
                      isSingle={false}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-[2px]" style={{ height: '100%' }}>
                  {displayMediaUrls.slice(1, 3).map((url, index) => (
                    <div key={index + 1} className="relative overflow-hidden" style={{ flex: 1, minHeight: 0 }}>
                      <div className="absolute inset-0">
                        <MediaGridCell
                          url={url}
                          type={displayMediaTypes[index + 1]}
                          index={index + 1}
                          isVisible={isVisible}
                          isSingle={false}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 pt-0 pb-1">
          <button
            onClick={handleLike}
            aria-label={liked ? 'Unlike post' : 'Like post'}
            className={`flex items-center gap-1.5 p-2 rounded-full group transition-colors ${
              liked ? 'text-red-500' : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10'
            }`}
          >
            <Heart
              className={`w-6 h-6 group-active:scale-125 transition-transform ${liked ? 'fill-current' : ''}`}
              strokeWidth={1.5}
            />
            <span className="text-base font-medium">{likesCount}</span>
          </button>
          <button
            onClick={handleOpenComments}
            aria-label="View comments"
            className="flex items-center gap-1.5 p-2 rounded-full group text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
          >
            <MessageCircle className="w-6 h-6 group-active:scale-125 transition-transform" strokeWidth={1.5} />
            <span className="text-base font-medium">{commentsCount}</span>
          </button>
        </div>
      </div>

      <Drawer open={showComments} onOpenChange={setShowComments}>
        <DrawerContent className="bg-white dark:bg-zinc-950 border-black/10 dark:border-white/10 p-0 max-h-[90vh]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-black/5 dark:border-white/5">
            <h2 className="text-base font-bold">Comments</h2>
            <button
              type="button"
              onClick={() => setShowComments(false)}
              aria-label="Close comments"
              className="p-2 rounded-full text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X size={20} />
            </button>
          </div>
          <div className="border-t border-black/5 dark:border-white/5 bg-white dark:bg-zinc-950">
            <div className="max-h-[60vh] overflow-y-auto">
              {loadingComments ? (
                <div className="flex items-center justify-center py-8">
                  <Loader centered={true} />
                </div>
              ) : comments.length > 0 ? (
                comments.map((comment) => {
                  const commentAuthorName = comment.author?.full_name || comment.author?.username || 'User';
                  const commentAvatar = comment.author?.avatar_url
                    ? `${MEDIA_PROXY_BASE}/avatars/${comment.author.avatar_url}`
                    : `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(commentAuthorName)}`;
                  return (
                    <div key={comment.id} className="border-b border-black/5 dark:border-white/5 p-4">
                      <div className="flex gap-3">
                        <div className="shrink-0">
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center">
                            <img
                              src={commentAvatar}
                              alt={commentAuthorName}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="font-bold text-sm">{commentAuthorName}</span>
                            {comment.author?.username && (
                              <span className="text-zinc-400 text-xs">@{comment.author.username}</span>
                            )}
                            <span className="text-zinc-400 text-xs">{formatTime(comment.created_at)}</span>
                          </div>
                          <p className="text-sm text-zinc-800 dark:text-zinc-200 break-words">{comment.content}</p>
                          {currentUserId === comment.author_id && (
                            deletingCommentId === comment.id ? (
                              <div className="mt-2 flex gap-2">
                                <button
                                  onClick={() => setDeletingCommentId(null)}
                                  className="text-xs px-2 py-1 bg-zinc-200 dark:bg-zinc-800 rounded hover:bg-zinc-300 dark:hover:bg-zinc-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={() => handleDeleteComment(comment.id)}
                                  className="text-xs px-2 py-1 bg-red-500 text-white rounded hover:bg-red-600"
                                >
                                  Confirm Delete
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setDeletingCommentId(comment.id)}
                                className="text-xs text-red-500 hover:underline mt-2"
                              >
                                Delete
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex flex-col items-center gap-2 py-10 text-zinc-500">
                  <div className="w-12 h-12 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center">
                    <MessageCircle className="w-6 h-6 text-zinc-400" strokeWidth={1.5} />
                  </div>
                  <p className="text-sm font-semibold text-zinc-500">No comments yet</p>
                  <p className="text-xs text-zinc-400">Be the first to share your thoughts!</p>
                </div>
              )}
            </div>

            {/* Comment input */}
            <div className="border-t border-black/5 dark:border-white/5 p-4 bg-zinc-50 dark:bg-zinc-900">
              <div className="flex gap-3">
                <div className="shrink-0">
                  <div className="w-8 h-8 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center">
                    {currentUserAvatar && (
                      <img
                        src={currentUserAvatar}
                        alt={currentUserProfile?.full_name || 'You'}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                </div>
                <div className="flex-1 flex flex-col gap-2">
                  <textarea
                    ref={commentInputRef}
                    value={newComment}
                    onChange={handleCommentChange}
                    placeholder="Add a comment..."
                    className="w-full bg-white dark:bg-zinc-800 border border-black/10 dark:border-white/10 rounded-2xl px-4 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                    rows={1}
                  />
                  {showMentions && mentionResults.length > 0 && (
                    <div className="bg-white dark:bg-zinc-800 border border-black/10 dark:border-white/10 rounded-2xl overflow-hidden">
                      {mentionResults.map((result) => (
                        <button
                          key={result.username}
                          onClick={() => selectMention(result.username)}
                          className="w-full flex items-center gap-2 px-4 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-left"
                        >
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold">{result.full_name}</p>
                            <p className="text-xs text-zinc-500">@{result.username}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    onClick={handleSubmitComment}
                    disabled={submittingComment || !newComment.trim()}
                    className="self-end px-4 py-2 bg-blue-500 text-white rounded-full text-sm font-bold hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {submittingComment ? <Loader centered={false} className="text-current" /> : <Send size={16} />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={showEdit} onOpenChange={setShowEdit}>
        <DrawerContent className="bg-white dark:bg-zinc-900 border-black/10 dark:border-white/10 pb-8 rounded-t-3xl">
          <div className="mx-auto w-full max-w-xl px-4 py-6 space-y-4">
            <div className="text-center space-y-1">
              <h3 className="text-lg font-bold">Edit post</h3>
              <p className="text-sm text-zinc-500">Update the text of your post.</p>
            </div>
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={4}
              maxLength={2000}
              aria-label="Post text"
              className="w-full resize-none rounded-2xl border border-black/10 bg-zinc-50 px-4 py-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-foreground/20 dark:border-white/10 dark:bg-zinc-800"
            />
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setShowEdit(false)}
                className="flex-1 px-4 py-3 text-base font-bold bg-zinc-200 dark:bg-zinc-800 rounded-2xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleEditPost}
                disabled={savingEdit || !editContent.trim()}
                className="flex-1 px-4 py-3 text-base font-bold bg-foreground text-background rounded-2xl transition-opacity hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {savingEdit ? <Loader centered={false} className="text-current" /> : 'Save'}
              </button>
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DrawerContent className="bg-zinc-100 dark:bg-zinc-900 border-black/10 dark:border-white/10 pb-8 rounded-t-3xl">
          <div className="mx-auto w-full max-w-xl">
            <div className="py-6 px-4 space-y-4">
              <div className="text-center space-y-2">
                <h3 className="text-lg font-bold">Delete this post?</h3>
                <p className="text-zinc-500">This action cannot be undone.</p>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 px-4 py-3 text-base font-bold bg-zinc-200 dark:bg-zinc-800 rounded-2xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="flex-1 px-4 py-3 text-base font-bold bg-red-500 text-white rounded-2xl hover:bg-red-600 transition-colors flex items-center justify-center gap-2"
                >
                  {deleting ? <Loader centered={false} className="text-current" /> : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
