'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Heart, MessageCircle, Share2, MoreVertical, Trash2, Bookmark, Copy, Repeat, CornerRightDown, Settings2, Play, Send, X, EyeOff, Flag, UserX } from 'lucide-react';
import { Loader } from '@/components/ui/loader';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  onHide?: (postId: string) => void;
  onFollowChange?: (userId: string, isFollowing: boolean) => void;
  avatarSize?: number;
  isNested?: boolean;
  community?: { id: string; name: string };
  is_community_post?: boolean;
  isFollower?: boolean;
  // Pre-fetched from parent to avoid N+1 queries per card
  currentUserId?: string | null;
  currentUserProfile?: { full_name: string; avatar_url: string; username?: string } | null;
  initialLiked?: boolean;
  initialReposted?: boolean;
  initialSaved?: boolean;
  // Whether this card is visible in the viewport (for lazy media loading)
  isVisible?: boolean;
  // Location information
  location_name?: string | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
}

interface CommentReply {
  id: string;
  content: string;
  created_at: string;
  user_id: string;
  votes_count?: number;
  user: {
    full_name: string;
    avatar_url?: string | null;
    username?: string;
  };
}

interface Comment {
  id: string;
  content: string;
  created_at: string;
  user_id: string;
  user: {
    full_name: string;
    avatar_url?: string | null;
    username?: string;
  };
  replies?: CommentReply[];
  votes_count?: number;
}

// A video that only loads when src is set, and pauses other playing videos
function LazyVideo({ src, className, controls, isSingle, onClick, onDoubleClick }: {
  src: string;
  className?: string;
  controls?: boolean;
  isSingle?: boolean;
  onClick?: (e: React.MouseEvent<HTMLVideoElement>) => void;
  onDoubleClick?: (e: React.MouseEvent<HTMLVideoElement>) => void;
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
    // Placeholder while not visible
    return (
      <div className={`${className} bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center ${isSingle ? 'aspect-video' : ''}`}>
        <Play className="w-10 h-10 text-zinc-400" />
      </div>
    );
  }

  return (
    <div className={isSingle ? 'w-full' : 'w-full h-full'}>
      {/* Show 16:9 placeholder until metadata (dimensions) are known */}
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
        onClick={onClick}
        onDoubleClick={onDoubleClick}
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
  onOpen,
  isSingle,
}: {
  url: string;
  type: string;
  index: number;
  overlay?: number;
  isVisible: boolean;
  onOpen?: (url: string, type: string) => void;
  isSingle?: boolean;
}) {
  return (
    <div
      className={`relative overflow-hidden bg-zinc-100 dark:bg-zinc-900 cursor-pointer group w-full ${isSingle ? 'h-auto' : 'h-full'}`}
      onClick={() => onOpen?.(url, type)}
    >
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
  post_number,
  slug,
  user,
  content,
  media_url,
  media_type,
  media_urls = [],
  media_types = [],
  likes_count: initialLikes = 0,
  comments_count: initialComments = 0,
  reposts_count: initialReposts = 0,
  views_count: initialViews = 0,
  reposted_id,
  original_post,
  created_at,
  onDelete,
  onHide,
  onFollowChange,
  avatarSize = 40,
  isNested = false,
  isFollower = false,
  currentUserId: propCurrentUserId,
  currentUserProfile: propCurrentUserProfile,
  initialLiked = false,
  initialReposted = false,
  initialSaved = false,
  isVisible = true,
}: PostCardProps) {
  const router = useRouter();
  const { mode: currentUserDisplayMode } = usePostDisplay();

  // Convert a raw Supabase storage URL (or relative path) to our authenticated proxy URL
  const toProxyUrl = (url: string): string => {
    if (!url) return url;
    // Already proxied
    if (url.startsWith('/api/media/')) return url;
    // Full Supabase storage URL
    const match = url.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)/);
    if (match) return `${MEDIA_PROXY_BASE}/${match[1]}/${match[2]}`;
    // Relative path like "posts/user-id/file.jpg"
    if (!url.startsWith('http')) return `${MEDIA_PROXY_BASE}/${url}`;
    return url;
  };

  // Merge legacy single media into arrays if they exist and arrays are empty
  const rawMediaUrls = (media_urls && media_urls.length > 0) ? media_urls : (media_url ? [media_url] : []);
  // Route all media through the authenticated proxy
  const finalMediaUrls = rawMediaUrls.map(toProxyUrl);

  // Derive media type from URL extension if type is missing
  const inferType = (url: string): string => {
    if (/\.(mp4|webm|mov|avi)(\?|$)/i.test(url)) return 'video';
    if (/\.(mp3|wav|ogg|aac|flac|m4a)(\?|$)/i.test(url)) return 'audio';
    return 'image';
  };
  const rawTypes = (media_types && media_types.length > 0) ? media_types : (media_type ? [media_type] : []);
  const finalMediaTypes = finalMediaUrls.map((url, i) => rawTypes[i] || inferType(url));

  // Limit to max 3 media items per post
  const displayMediaUrls = finalMediaUrls.slice(0, 3);
  const displayMediaTypes = finalMediaTypes.slice(0, 3);

  const hasMedia = displayMediaUrls.length > 0 && displayMediaUrls[0] !== null && displayMediaUrls[0] !== '';

  const [currentUserId, setCurrentUserId] = useState<string | null>(propCurrentUserId ?? null);
  const [isFollowing, setIsFollowing] = useState(isFollower);
  const [updatingFollow, setUpdatingFollow] = useState(false);
  const [liked, setLiked] = useState(initialLiked);
  const [liking, setLiking] = useState(false);
  const [likesCount, setLikesCount] = useState(initialLikes);
  const [viewsCount, setViewsCount] = useState(initialViews);

  // Sync liked/reposted/saved state when parent updates userPostStatus
  useEffect(() => { if (!liking) setLiked(initialLiked); }, [initialLiked]);
  useEffect(() => { setIsFollowing(isFollower); }, [isFollower]);
  useEffect(() => { setLikesCount(initialLikes); }, [initialLikes]);
  useEffect(() => { setViewsCount(initialViews); }, [initialViews]);
  const [commentsCount, setCommentsCount] = useState(initialComments);
  const [repostsCount, setRepostsCount] = useState(initialReposts);
  const [reposted, setReposted] = useState(initialReposted);
  const [showRepostConfirm, setShowRepostConfirm] = useState(false);
  const [reposting, setReposting] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentSortOrder, setCommentSortOrder] = useState<'ranked' | 'newest' | 'oldest'>('ranked');
  const [showCommentSortMenu, setShowCommentSortMenu] = useState(false);
  const [selectedCommentMenu, setSelectedCommentMenu] = useState<string | null>(null);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [showPostMenu, setShowPostMenu] = useState(false);
  const [deleting, setDeleting] = useState(false);
    const [replyingTo, setReplyingTo] = useState<{ id: string; name: string } | null>(null);
    const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
    const [currentUserProfile, setCurrentUserProfile] = useState<{ full_name: string; avatar_url: string; username?: string } | null>(propCurrentUserProfile ?? null);
    const [isExpanded, setIsExpanded] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
      const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
      const [isSaved, setIsSaved] = useState(initialSaved);
      const [mentionResults, setMentionResults] = useState<any[]>([]);
      const [showMentions, setShowMentions] = useState(false);
        const [viewportHeight, setViewportHeight] = useState<number | null>(null);
        const [votedComments, setVotedComments] = useState<Set<string>>(new Set());
        const [showCommentMenu, setShowCommentMenu] = useState<string | null>(null);
        const commentsEndRef = useRef<HTMLDivElement>(null);

        const scrollToBottom = () => {
          commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        };

        useEffect(() => {
          // Disabled: Do not auto-scroll to bottom when opening comments
          // if (showComments) {
          //   scrollToBottom();
          // }
        }, [comments, showComments]);

          useEffect(() => {
            if (typeof window === 'undefined' || !window.visualViewport) return;

            const handleResize = () => {
              if (window.visualViewport) {
                const newHeight = window.visualViewport.height;
                setViewportHeight(newHeight);
                
                // Disabled: Do not scroll when keyboard opens
                // if (newHeight < window.innerHeight * 0.8) {
                //   setTimeout(scrollToBottom, 150);
                // }
              }
            };

            window.visualViewport.addEventListener('resize', handleResize);
            // Initialize height
            setViewportHeight(window.visualViewport.height);

            return () => {
              window.visualViewport?.removeEventListener('resize', handleResize);
            };
          }, []); // Only once on mount

        const commentInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!showPostMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPostMenu(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPostMenu]);


  const handleCommentChange = async (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setNewComment(value);
    
    // Auto-expand height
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
    
    const newValue = words.join(' ') + textAfterCursor;
    setNewComment(newValue);
    setShowMentions(false);
    commentInputRef.current.focus();
  };

  const handleSavePost = async () => {
    if (!currentUserId) {
      toast.error('Please login to save posts');
      return;
    }

    const wasSaved = isSaved;
    setIsSaved(!isSaved);

    try {
      if (wasSaved) {
        await supabase
          .from('saved_posts')
          .delete()
          .eq('user_id', currentUserId)
          .eq('post_id', id);
        toast.success('Post removed from saved');
      } else {
        await supabase
          .from('saved_posts')
          .upsert({ 
            user_id: currentUserId,
            post_id: id,
          });
        toast.success('Post saved');
      }
    } catch (error) {
      setIsSaved(wasSaved);
      toast.error('Failed to save post');
    }
  };

  const handleToggleFollow = async () => {
    if (!currentUserId) {
      toast.error('Please login to follow users');
      return;
    }
    if (!user_id || user_id === currentUserId || updatingFollow) return;

    const nextFollowing = !isFollowing;
    setUpdatingFollow(true);
    try {
      const response = await fetch('/api/follow', {
        method: nextFollowing ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ follower_id: currentUserId, following_id: user_id }),
      });
      if (!response.ok) throw new Error('Follow request failed');
      setIsFollowing(nextFollowing);
      onFollowChange?.(user_id, nextFollowing);
    } catch {
      toast.error(nextFollowing ? 'Failed to follow user' : 'Failed to unfollow user');
    } finally {
      setUpdatingFollow(false);
    }
  };

  const handleLike = async () => {
    if (!currentUserId) {
      toast.error('Please login to like posts');
      return;
    }

    const wasLiked = liked;
    setLiked(!wasLiked);
    setLikesCount(wasLiked ? Math.max(0, likesCount - 1) : likesCount + 1);
    setLiking(true);

    try {
      // Likes are validated and point-awarded server-side (one like point per
      // user per post, duplicates ignored by the database).
      const response = await fetch(`/api/posts/${id}/like`, {
        method: wasLiked ? 'DELETE' : 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Like request failed');
      const result = await response.json();
      setLiked(Boolean(result.liked));
      if (typeof result.likesCount === 'number') setLikesCount(result.likesCount);
    } catch (error) {
      setLiked(wasLiked);
      setLikesCount(likesCount);
      toast.error('Failed to like post');
    } finally {
      setLiking(false);
    }
  };

  const handleSharePost = async () => {
    const postUrl = `${window.location.origin}/post/${id}`;
    
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Post by ${user.full_name}`,
          text: content.substring(0, 100),
          url: postUrl,
        });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          navigator.clipboard.writeText(postUrl);
          toast.success('Link copied to clipboard');
        }
      }
    } else {
      navigator.clipboard.writeText(postUrl);
      toast.success('Link copied to clipboard');
    }
  };

  const handleRepost = async () => {
    if (!currentUserId) {
      toast.error('Please login to repost');
      return;
    }

    setReposting(true);
    try {
      // Reposts are created and rewarded server-side (one repost point per
      // user per post, duplicates ignored by the database).
      const response = await fetch(`/api/posts/${id}/repost`, {
        method: reposted ? 'DELETE' : 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Repost request failed');
      const result = await response.json();
      setReposted(Boolean(result.reposted));
      if (typeof result.repostsCount === 'number') setRepostsCount(result.repostsCount);
      toast.success(result.reposted ? 'Reposted!' : 'Repost removed');
      setShowRepostConfirm(false);
    } catch (error) {
      toast.error('Failed to repost');
    } finally {
      setReposting(false);
    }
  };

  const handleHidePost = async () => {
    setShowPostMenu(false);
    if (!currentUserId) {
      toast.error('Please login to hide posts');
      return;
    }
    try {
      const response = await fetch(`/api/posts/${id}/hide`, { method: 'POST', credentials: 'include' });
      if (!response.ok) throw new Error('Hide request failed');
      toast.success('Post hidden from your feed');
      onHide?.(id);
    } catch (error) {
      toast.error('Failed to hide post');
    }
  };

  const handleReportPost = async () => {
    setShowPostMenu(false);
    if (!currentUserId) {
      toast.error('Please login to report posts');
      return;
    }
    try {
      const response = await fetch(`/api/posts/${id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ reason: 'inappropriate' }),
      });
      if (!response.ok) throw new Error('Report request failed');
      toast.success('Post reported. Thanks for helping keep Sharable safe.');
    } catch (error) {
      toast.error('Failed to report post');
    }
  };

  const handleBlockAuthor = async () => {
    setShowPostMenu(false);
    if (!currentUserId) {
      toast.error('Please login to block users');
      return;
    }
    if (!user_id) return;
    try {
      const response = await fetch(`/api/users/${user_id}/block`, { method: 'POST', credentials: 'include' });
      if (!response.ok) throw new Error('Block request failed');
      toast.success('User blocked. Their posts will no longer appear in your feed.');
      onHide?.(id);
    } catch (error) {
      toast.error('Failed to block user');
    }
  };

  const handleOpenComments = async () => {
    setShowComments(!showComments);
    if (!showComments && comments.length === 0) {
      setLoadingComments(true);
      try {
        const response = await fetch(`/api/posts/${id}/comments`, { credentials: 'include' });
        if (!response.ok) throw new Error('Failed to load comments');
        const payload = await response.json();
        setComments(Array.isArray(payload.data) ? payload.data : []);
      } catch (error) {
        toast.error('Failed to load comments');
      } finally {
        setLoadingComments(false);
      }
    }
  };

  const handleSubmitComment = async () => {
    if (!newComment.trim() || !currentUserId) {
      toast.error('Please enter a comment');
      return;
    }

    setSubmittingComment(true);
    try {
      // Comments are validated and point-awarded server-side (one comment
      // reward per user per post regardless of how many comments are posted).
      const response = await fetch(`/api/posts/${id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ content: newComment, parentCommentId: replyingTo?.id ?? null }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Failed to post comment');

      if (replyingTo) {
        setComments((previous) => previous.map((comment) =>
          comment.id === replyingTo.id
            ? { ...comment, replies: [...(comment.replies || []), payload.data] }
            : comment,
        ));
        setExpandedReplies((previous) => new Set(previous).add(replyingTo.id));
      } else {
        setComments((previous) => [payload.data, ...previous]);
      }
      setNewComment('');
      setReplyingTo(null);
      setCommentsCount(commentsCount + 1);
      toast.success('Comment posted!');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to post comment');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const response = await fetch(`/api/posts/${id}/comments?commentId=${commentId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to delete comment');
      const payload = await response.json();

      const withoutDeleted = (list: Comment[]): Comment[] =>
        list
          .filter(c => c.id !== commentId)
          .map(c => ({ ...c, replies: (c.replies || []).filter(r => r.id !== commentId) }));

      setComments(withoutDeleted(comments));
      if (typeof payload.commentsCount === 'number') setCommentsCount(payload.commentsCount);
      else setCommentsCount(Math.max(0, commentsCount - 1));
      toast.success('Comment deleted');
      setDeletingCommentId(null);
    } catch (error) {
      toast.error('Failed to delete comment');
    }
  };

  const handleVoteComment = async (commentId: string) => {
    if (!currentUserId) {
      toast.error('Please login to vote');
      return;
    }

    const hasVoted = votedComments.has(commentId);
    const newVoted = new Set(votedComments);

    if (hasVoted) {
      newVoted.delete(commentId);
    } else {
      newVoted.add(commentId);
    }

    setVotedComments(newVoted);

    try {
      if (hasVoted) {
        await supabase
          .from('comment_votes')
          .delete()
          .eq('user_id', currentUserId)
          .eq('comment_id', commentId);
      } else {
        await supabase
          .from('comment_votes')
          .insert({ user_id: currentUserId, comment_id: commentId });
      }
    } catch (error) {
      setVotedComments(votedComments);
      toast.error('Failed to vote');
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await supabase
        .from('posts')
        .delete()
        .eq('id', id);
      
      toast.success('Post deleted');
      onDelete?.(id);
      setShowDeleteConfirm(false);
    } catch (error) {
      toast.error('Failed to delete post');
    } finally {
      setDeleting(false);
    }
  };

  // Get avatar source
  const avatarSrc = user.avatar_url 
    ? (user.avatar_url.startsWith('http') 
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

  // Format time helper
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

  if (reposted_id && !isNested) {
    if (!original_post) {
      return (
        <div className="p-4 border-b border-black/5 dark:border-white/5">
          <div className="flex items-center gap-2 text-zinc-500 mb-2">
            <Repeat className="w-4 h-4" />
            <span className="text-sm font-medium">Reposted by {authorName}</span>
          </div>
          <div className="bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl p-4 border border-black/5 dark:border-white/5">
            <p className="text-zinc-500 italic">Original post unavailable</p>
          </div>
        </div>
      );
    }

    return (
      <div className="border-b border-black/5 dark:border-white/5 pb-2">
        <div className="px-4 py-2 flex items-center gap-2 text-zinc-500">
          <Repeat className="w-4 h-4" />
          <span className="text-sm font-medium">Reposted by {authorName}</span>
        </div>
        <PostCard 
          {...original_post} 
          isNested={true} 
          currentUserId={currentUserId}
          currentUserProfile={currentUserProfile}
        />
      </div>
    );
  }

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
              {(user.username || created_at) && (
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {user.username && <span className="truncate">@{user.username}</span>}
                  {user.username && created_at && <span aria-hidden="true">·</span>}
                  {created_at && <span className="shrink-0">{formatTime(created_at)}</span>}
                </div>
              )}
            </div>
          </div>
          {!isNested && (
            <div className="flex shrink-0 items-center gap-1">
              {currentUserId && user_id && currentUserId !== user_id && !isFollowing && (
                <button
                  type="button"
                  onClick={handleToggleFollow}
                  disabled={updatingFollow}
                  aria-pressed={isFollowing}
                  className={`min-w-[72px] rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                    isFollowing
                      ? 'border-black/10 bg-zinc-100 text-zinc-700 hover:border-red-500/40 hover:bg-red-50 hover:text-red-500 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-red-900/20'
                      : 'border-transparent bg-black text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200'
                  }`}
                >
                  {updatingFollow ? '…' : 'Follow'}
                </button>
              )}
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
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          navigator.clipboard.writeText(content);
                          toast.success('Post text copied');
                          setShowPostMenu(false);
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Copy size={18} strokeWidth={1.5} />
                        Copy Text
                      </button>
                      {currentUserId !== user_id && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={handleHidePost}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <EyeOff size={18} strokeWidth={1.5} />
                            Hide Post
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={handleReportPost}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <Flag size={18} strokeWidth={1.5} />
                            Report Post
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={handleBlockAuthor}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-900/20"
                          >
                            <UserX size={18} strokeWidth={1.5} />
                            Block User
                          </button>
                        </>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
              </div>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="mb-3">
          <p className="text-[16px] text-zinc-800 dark:text-zinc-200 leading-normal whitespace-pre-wrap break-words">
            <MentionText text={content} />
          </p>
        </div>

        {/* Media */}
        {hasMedia && (
          <div className="mb-3 rounded-2xl overflow-hidden border border-black/5 dark:border-white/10">
            {displayMediaUrls.length === 1 ? (
              // Single media: show at original aspect ratio
              <MediaGridCell
                url={displayMediaUrls[0]}
                type={displayMediaTypes[0]}
                index={0}
                isVisible={isVisible}
                isSingle={true}
              />
            ) : displayMediaUrls.length === 2 ? (
              // 2 media: side by side 1:1 each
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
              // 3 media: left 1 large full-height, right 2 stacked equal halves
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

            <div className="flex items-center justify-between pt-0 pb-1">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleLike}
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
                  className="flex items-center gap-1.5 p-2 rounded-full group text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                >
                    <MessageCircle className="w-6 h-6 group-active:scale-125 transition-transform" strokeWidth={1.5} />
                    <span className="text-base font-medium">{commentsCount}</span>
                  </button>
                <button
                  onClick={handleSharePost}
                  className="flex items-center gap-1.5 p-2 rounded-full group text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                >
                    <Share2 className="w-6 h-6 group-active:scale-125 transition-transform" strokeWidth={1.5} />
                  </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowRepostConfirm(true)}
                  className={`flex items-center gap-1.5 p-2 rounded-full group transition-colors ${
                    reposted ? 'text-green-500' : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10'
                  }`}
                >
                  <Repeat className={`w-6 h-6 group-active:rotate-180 transition-transform ${reposted ? 'stroke-[2.5px]' : ''}`} strokeWidth={1.5} />
                  <span className="text-base font-medium">{repostsCount}</span>
                </button>
                <button
                  onClick={handleSavePost}
                  className={`flex items-center p-2 rounded-full group transition-colors ${
                    isSaved ? 'text-yellow-500' : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10'
                  }`}
                >
                  <Bookmark className={`w-6 h-6 group-active:scale-125 transition-transform ${isSaved ? 'fill-current' : ''}`} strokeWidth={1.5} />
                </button>
              </div>
            </div>
      </div>

            <Drawer open={showRepostConfirm} onOpenChange={setShowRepostConfirm}>
              <DrawerContent className="bg-zinc-100 dark:bg-zinc-900 border-black/10 dark:border-white/10 pb-8 rounded-t-[8px]">
                <div className="mx-auto w-full max-w-xl">
                  <div className="py-6 px-4 space-y-4">
                    <div className="text-center space-y-2">
                      <h3 className="text-lg font-bold">{reposted ? 'Remove repost?' : 'Repost this?'}</h3>
                      <p className="text-zinc-500">
                        {reposted 
                          ? 'This will remove the repost from your profile and feed.' 
                          : 'This will share this post to your profile and the feed of your followers.'}
                      </p>
                    </div>
                    <div className="flex gap-3 pt-2">
                      <button
                        onClick={() => setShowRepostConfirm(false)}
                        className="flex-1 px-4 py-3 text-base font-bold bg-zinc-200 dark:bg-zinc-800 rounded-2xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleRepost}
                        disabled={reposting}
                        className="flex-1 px-4 py-3 text-base font-bold bg-green-500 text-white rounded-2xl hover:bg-green-600 transition-colors flex items-center justify-center gap-2"
                      >
                        {reposting ? <Loader centered={false} className="text-current" /> : (reposted ? 'Remove' : 'Repost')}
                      </button>
                    </div>
                  </div>
                </div>
              </DrawerContent>
            </Drawer>

      <Drawer open={showComments} onOpenChange={setShowComments}>
        <DrawerContent className="z-[100] h-[88dvh] max-h-[90dvh] rounded-t-[24px] border-black/10 bg-white p-0 pb-[env(safe-area-inset-bottom)] dark:border-white/10 dark:bg-zinc-950">
          <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between border-b border-black/5 px-4 py-2.5 dark:border-white/5">
              <div className="flex items-center gap-1">
                <button onClick={handleLike} aria-label={liked ? 'Unlike post' : 'Like post'} className={`flex items-center gap-1.5 rounded-full p-2 transition-colors ${liked ? 'text-red-500' : 'text-zinc-500 dark:text-zinc-400'}`}>
                  <Heart className={`h-6 w-6 ${liked ? 'fill-current' : ''}`} strokeWidth={1.5} />
                  <span className="text-sm font-medium">{likesCount}</span>
                </button>
                <button onClick={() => document.getElementById(`comments-list-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} aria-label="View comments" className="flex items-center gap-1.5 rounded-full p-2 text-zinc-500 dark:text-zinc-400">
                  <MessageCircle className="h-6 w-6" strokeWidth={1.5} />
                  <span className="text-sm font-medium">{commentsCount}</span>
                </button>
                <button onClick={handleSharePost} aria-label="Share post" className="rounded-full p-2 text-zinc-500 dark:text-zinc-400">
                  <Share2 className="h-6 w-6" strokeWidth={1.5} />
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => setShowRepostConfirm(true)} aria-label="Repost" className={`flex items-center gap-1.5 rounded-full p-2 ${reposted ? 'text-green-500' : 'text-zinc-500 dark:text-zinc-400'}`}>
                  <Repeat className="h-6 w-6" strokeWidth={1.5} />
                  <span className="text-sm font-medium">{repostsCount}</span>
                </button>
                <button onClick={handleSavePost} aria-label={isSaved ? 'Unsave post' : 'Save post'} className={`rounded-full p-2 ${isSaved ? 'text-yellow-500' : 'text-zinc-500 dark:text-zinc-400'}`}>
                  <Bookmark className={`h-6 w-6 ${isSaved ? 'fill-current' : ''}`} strokeWidth={1.5} />
                </button>
              </div>
            </div>

            <div className="shrink-0 border-b border-black/5 px-4 py-3 dark:border-white/5">
              <h2 className="text-base font-bold">Comments</h2>
            </div>

            <div id={`comments-list-${id}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {loadingComments ? (
                <div className="flex items-center justify-center py-10"><Loader centered /></div>
              ) : comments.length > 0 ? (
                comments.map((comment) => {
                  const hasVoted = votedComments.has(comment.id);
                  const avatarSrc = comment.user.avatar_url
                    ? (comment.user.avatar_url.startsWith('http') ? comment.user.avatar_url : `${MEDIA_PROXY_BASE}/avatars/${comment.user.avatar_url}`)
                    : `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(comment.user.full_name || 'User')}`;
                  return (
                    <div key={comment.id} className="flex gap-3 border-b border-black/5 px-4 py-4 dark:border-white/5">
                      <img src={avatarSrc} alt={comment.user.full_name} className="h-10 w-10 shrink-0 rounded-full bg-zinc-100 object-cover dark:bg-zinc-900" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold">{comment.user.full_name}</span>
                          <button type="button" onClick={() => setSelectedCommentMenu(comment.id)} aria-label={`Options for ${comment.user.full_name}'s comment`} className="-mr-2 -mt-1 rounded-full p-2 text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10">
                            <MoreVertical size={20} />
                          </button>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm leading-5 text-zinc-800 dark:text-zinc-200">{comment.content}</p>
                        <div className="mt-2 flex items-center gap-4">
                          <button type="button" onClick={() => { setReplyingTo({ id: comment.id, name: comment.user.username || comment.user.full_name }); commentInputRef.current?.focus(); }} className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-foreground">
                            <CornerRightDown size={16} strokeWidth={1.8} /> Reply
                          </button>
                          <button type="button" onClick={() => handleVoteComment(comment.id)} aria-label={hasVoted ? 'Remove comment like' : 'Like comment'} className={`inline-flex items-center gap-1 text-xs ${hasVoted ? 'text-red-500' : 'text-zinc-500 hover:text-red-500'}`}>
                            <Heart className={`h-4 w-4 ${hasVoted ? 'fill-current' : ''}`} strokeWidth={1.5} />
                            {comment.votes_count ? <span>{comment.votes_count}</span> : null}
                          </button>
                          {comment.replies && comment.replies.length > 0 && (
                            <button type="button" onClick={() => setExpandedReplies((previous) => { const next = new Set(previous); next.has(comment.id) ? next.delete(comment.id) : next.add(comment.id); return next; })} className="text-xs font-semibold text-blue-500">
                              {expandedReplies.has(comment.id) ? 'Hide' : 'View'} {comment.replies.length} {comment.replies.length === 1 ? 'reply' : 'replies'}
                            </button>
                          )}
                        </div>

                        {expandedReplies.has(comment.id) && comment.replies && comment.replies.length > 0 && (
                          <div className="mt-3 space-y-3 border-l border-zinc-200 pl-3 dark:border-zinc-800">
                            {comment.replies.map((reply) => (
                              <div key={reply.id} className="flex gap-2">
                                <img src={reply.user.avatar_url ? (reply.user.avatar_url.startsWith('http') ? reply.user.avatar_url : `${MEDIA_PROXY_BASE}/avatars/${reply.user.avatar_url}`) : `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(reply.user.full_name || 'User')}`} alt={reply.user.full_name} className="h-8 w-8 shrink-0 rounded-full object-cover" />
                                <div className="min-w-0">
                                  <p className="text-xs font-bold">{reply.user.full_name}</p>
                                  <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-zinc-700 dark:text-zinc-300">{reply.content}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {deletingCommentId === comment.id && (
                          <div className="mt-3 flex gap-2">
                            <button onClick={() => setDeletingCommentId(null)} className="rounded-lg bg-muted px-3 py-1.5 text-xs">Cancel</button>
                            <button onClick={() => handleDeleteComment(comment.id)} className="rounded-lg bg-red-500 px-3 py-1.5 text-xs text-white">Confirm delete</button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex flex-col items-center gap-2 py-12 text-zinc-500">
                  <MessageCircle className="h-8 w-8 text-zinc-400" strokeWidth={1.5} />
                  <p className="text-sm font-semibold">No comments yet</p>
                  <p className="text-xs text-zinc-400">Be the first to share your thoughts!</p>
                </div>
              )}
              <div ref={commentsEndRef} />
            </div>

            <div className="shrink-0 border-t border-black/5 bg-white px-4 pt-3 dark:border-white/5 dark:bg-zinc-950">
              {replyingTo && (
                <div className="mb-2 flex items-center justify-between text-xs text-zinc-500">
                  <span>Replying to <strong>{replyingTo.name}</strong></span>
                  <button type="button" onClick={() => setReplyingTo(null)} aria-label="Cancel reply" className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10"><X size={16} /></button>
                </div>
              )}
              <div className="flex items-center gap-3 pb-[max(12px,env(safe-area-inset-bottom))]">
                {currentUserProfile?.avatar_url ? (
                  <img src={currentUserProfile.avatar_url.startsWith('http') ? currentUserProfile.avatar_url : `${MEDIA_PROXY_BASE}/avatars/${currentUserProfile.avatar_url}`} alt={currentUserProfile.full_name} className="h-10 w-10 shrink-0 rounded-full object-cover" />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-sm font-semibold text-zinc-500 dark:bg-zinc-900">{currentUserProfile?.full_name?.slice(0, 1) || 'U'}</div>
                )}
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-black/10 bg-zinc-50 py-1.5 pl-4 pr-1.5 dark:border-white/10 dark:bg-zinc-900">
                  <textarea ref={commentInputRef} value={newComment} onChange={handleCommentChange} placeholder={replyingTo ? `Reply to ${replyingTo.name}...` : 'Add a comment...'} className="max-h-24 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-zinc-400" rows={1} />
                  <button type="button" onClick={handleSubmitComment} disabled={submittingComment || !newComment.trim()} aria-label={replyingTo ? 'Send reply' : 'Send comment'} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-500 text-white transition-colors hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50">
                    {submittingComment ? <Loader centered={false} className="text-current" /> : <Send size={24} strokeWidth={2} />}
                  </button>
                </div>
              </div>
              {showMentions && mentionResults.length > 0 && (
                <div className="mb-3 max-h-40 overflow-y-auto rounded-2xl border border-black/10 bg-white dark:border-white/10 dark:bg-zinc-900">
                  {mentionResults.map((result) => (
                    <button key={result.username} onClick={() => selectMention(result.username)} className="flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800">
                      <div className="h-7 w-7 overflow-hidden rounded-full bg-muted">{result.avatar_url ? <img src={`${MEDIA_PROXY_BASE}/avatars/${result.avatar_url}`} alt="" className="h-full w-full object-cover" /> : null}</div>
                      <span className="min-w-0"><span className="block truncate text-sm font-bold">{result.full_name}</span><span className="block text-xs text-zinc-500">@{result.username}</span></span>
                    </button>
                  ))}
                </div>
              )}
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

          <AnimatePresence>
            {selectedCommentMenu && (
              <>
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-[110] bg-black/20 dark:bg-black/40 backdrop-blur-sm"
                  onClick={() => setSelectedCommentMenu(null)}
                />
                <motion.div
                  initial={{ opacity: 0, y: 100 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 100 }}
                  className="fixed bottom-0 left-0 right-0 z-[120] max-w-xl mx-auto bg-white dark:bg-zinc-900 rounded-t-3xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,16px)]"
                >
                  <div className="w-12 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-full mx-auto mt-3 mb-2" />
                  <div className="px-2 py-2">
                    <button 
                      onClick={() => {
                        const comment = comments.find(c => c.id === selectedCommentMenu) || 
                                       comments.flatMap(c => c.replies || []).find(r => r.id === selectedCommentMenu);
                        if (comment) {
                          navigator.clipboard.writeText(comment.content);
                          toast.success('Comment copied');
                        }
                        setSelectedCommentMenu(null);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-4 text-base font-medium hover:bg-black/5 dark:hover:bg-white/5 transition-colors rounded-2xl"
                    >
                      <Copy size={20} strokeWidth={1.5} />
                      Copy Text
                    </button>
                    {(comments.find(c => c.id === selectedCommentMenu)?.user_id === currentUserId || 
                      comments.flatMap(c => c.replies || []).find(r => r.id === selectedCommentMenu)?.user_id === currentUserId) && (
                      <button 
                        onClick={() => {
                          setDeletingCommentId(selectedCommentMenu);
                          setSelectedCommentMenu(null);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-4 text-base font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors rounded-2xl"
                      >
                        <Trash2 size={20} strokeWidth={1.5} />
                        Delete Comment
                      </button>
                    )}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
    </div>
  );
}
