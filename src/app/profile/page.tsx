'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { PostCard } from '@/components/PostCard';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { BottomNav } from '@/components/BottomNav';
import { Calendar, User, Menu, UserCircle, AtSign, Cake, Mars, Venus, Heart } from 'lucide-react';
import { MainMenu } from '@/components/MainMenu';
import { ProfileSkeleton } from '@/components/ProfileSkeleton';
import { FollowListSheet } from '@/components/FollowListSheet';
import { useScrollDirection } from '@/hooks/use-scroll-direction';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { MentionText } from '@/components/MentionText';

type Tab = 'posts' | 'about';

interface Profile {
  id: string;
  full_name: string;
  username: string;
  avatar_url: string;
  cover_url?: string;
  account_type?: string;
  identity_tag?: string | null;
  // Personal fields
  bio?: string;
  date_of_birth?: string;
  gender?: string;
  relationship_status?: string;
  // Brand fields
  description?: string;
  since?: string;
  org_type?: string;
  saved_visibility?: 'public' | 'private';
  created_at?: string;
}

export default function ProfilePage() {
  const isHeaderVisible = useScrollDirection();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('posts');
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [followSheet, setFollowSheet] = useState<'followers' | 'following' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (menuOpen) {
      document.body.classList.add('no-scroll');
    } else {
      document.body.classList.remove('no-scroll');
    }
    return () => {
      document.body.classList.remove('no-scroll');
    };
  }, [menuOpen]);

  const handleDeletePost = (postId: string) => {
    setPosts(prev => prev.filter(p => p.id !== postId));
  };

  useEffect(() => {
    async function fetchProfile() {
      try {
        const { data: { user } } = await supabase.auth.getUser();

        if (user) {
          const { data: profileData } = await supabase
            .from('profiles')
            .select('id, user_id, username, full_name, avatar_url, bio, location, website, account_type, created_at, post_display_mode')
            .eq('id', user.id)
            .maybeSingle();

          if (profileData) {
            setProfile(profileData);
          }

          const { data: postsData } = await supabase
            .from('posts')
            .select('*, user:profiles!posts_author_id_fkey(id, full_name, avatar_url, username, post_display_mode)')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false });

          if (postsData) {
            setPosts(postsData);
          }

          const countsRes = await fetch(`/api/follow?user_id=${user.id}`);
          if (countsRes.ok) {
            const countsData = await countsRes.json();
            setFollowersCount(countsData.followers_count || 0);
            setFollowingCount(countsData.following_count || 0);
          }
        }
      } catch (err) {
        console.error('Profile fetch error:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchProfile();
  }, []);


  const coverSrc = profile?.cover_url && profile.cover_url.trim() !== ''
    ? `/api/media/covers/${profile.cover_url}`
    : null;

  const avatarSrc = profile?.avatar_url && profile.avatar_url.trim() !== ''
    ? `/api/media/avatars/${profile.avatar_url}`
    : null;

  const formatDate = (dateString: string) => {
    if (!dateString) return 'Not set';
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  if (loading) {
    return (
      <>
        <ProfileSkeleton />
        <BottomNav />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-black dark:selection:bg-white selection:text-white dark:selection:text-black">

      <MainMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        avatarSrc={avatarSrc}
      />

      <main className="w-full pb-20">
        <div className="relative">
          <div className="w-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden" style={{height: '120px'}}>
            {coverSrc ? (
              <img
                src={coverSrc}
                alt="Cover"
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-zinc-200 dark:from-zinc-800 to-zinc-300 dark:to-zinc-900" />
            )}
          </div>

          <div className="absolute -bottom-10 left-4 w-20 h-20">
            <div className="w-full h-full rounded-full border-4 border-white dark:border-black overflow-hidden bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={profile?.full_name || 'User'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserCircle size={52} strokeWidth={1} className="text-zinc-400 dark:text-zinc-600" />
              )}
            </div>
          </div>

          <button
            onClick={() => setMenuOpen(true)}
            className="absolute top-4 right-4 p-2.5 bg-white/90 dark:bg-black/90 backdrop-blur-sm text-foreground rounded-full border border-black/10 dark:border-white/10 hover:bg-white dark:hover:bg-black transition-colors"
          >
            <Menu size={24} strokeWidth={1.5} />
          </button>
        </div>

        <div className="mt-12 px-4">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold leading-tight">{profile?.full_name || profile?.username}</h1>
            <VerifiedBadge username={profile?.username} />
          </div>
          <p className="mt-1 text-[15px] font-medium text-zinc-500 dark:text-zinc-400">@{profile?.username}</p>
          <div className="flex items-center gap-4 mt-4">
            <div className="text-center">
              <span className="font-bold">{posts.length}</span>
              <span className="text-zinc-500 text-sm ml-1">Posts</span>
            </div>
            <button type="button" onClick={() => setFollowSheet('followers')} className="text-center hover:opacity-70 transition-opacity">
              <span className="font-bold">{followersCount}</span>
              <span className="text-zinc-500 text-sm ml-1">Followers</span>
            </button>
            <button type="button" onClick={() => setFollowSheet('following')} className="text-center hover:opacity-70 transition-opacity">
              <span className="font-bold">{followingCount}</span>
              <span className="text-zinc-500 text-sm ml-1">Following</span>
            </button>
          </div>

          {(() => {
            const blurb = profile?.account_type === 'brand' ? profile?.description : profile?.bio;
            return blurb ? (
              <p className="mt-4 text-zinc-700 dark:text-zinc-300 text-[15px] leading-relaxed">
                <MentionText text={blurb} />
              </p>
            ) : null;
          })()}

          <div className="flex gap-3 mt-6 mb-6">
            <Link
              href="/profile/edit"
              className="flex-1 flex items-center justify-center px-4 py-2.5 bg-black dark:bg-white text-white dark:text-black font-bold text-sm rounded-full hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
            >
              Edit Profile
            </Link>
          </div>

          <div className="flex mt-6">
            <button
              onClick={() => setActiveTab('posts')}
              className={`flex-1 py-3 text-sm font-bold transition-colors relative ${
                activeTab === 'posts' ? 'text-foreground' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
              }`}
            >
              Posts
              {activeTab === 'posts' && (
                <motion.div
                  layoutId="activeTab"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-black dark:bg-white"
                />
              )}
            </button>
            <button
              onClick={() => setActiveTab('about')}
              className={`flex-1 py-3 text-sm font-bold transition-colors relative ${
                activeTab === 'about' ? 'text-foreground' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
              }`}
            >
              About
              {activeTab === 'about' && (
                <motion.div
                  layoutId="activeTab"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-black dark:bg-white"
                />
              )}
            </button>
          </div>
        </div>

        <div className="mt-4">
          {activeTab === 'posts' ? (
            posts.length > 0 ? (
              <div className="flex flex-col">
                {posts.map((post) => (
                  <PostCard
                    key={post.id}
                    {...post}
                    onDelete={handleDeletePost}
                    avatarSize={40}
                  />
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-center px-4">
                <div className="w-16 h-16 bg-zinc-100 dark:bg-zinc-900 rounded-full flex items-center justify-center mb-4">
                  <span className="text-2xl">📭</span>
                </div>
                <h3 className="text-xl font-bold mb-2">No posts yet</h3>
                <p className="text-zinc-500 max-w-[240px]">
                  Share your first post with the world!
                </p>
              </div>
            )
          ) : (
            <div className="px-4 py-4 space-y-4">
              {/* Bio */}
              <div className="bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl p-4 border border-black/5 dark:border-white/5">
                <h3 className="text-sm font-bold text-foreground mb-2">Bio</h3>
                <p className="text-foreground leading-relaxed text-[15px]">
                  {profile?.bio ? <MentionText text={profile.bio} /> : 'No bio yet.'}
                </p>
              </div>

              {/* Details */}
              <div className="bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl p-4 border border-black/5 dark:border-white/5 space-y-6">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
                    <UserCircle size={22} strokeWidth={1.5} />
                  </div>
                  <div className="flex-1">
                    <p className="text-[12px] text-zinc-500 dark:text-zinc-400 font-medium">Full Name</p>
                    <p className="font-semibold text-foreground">{profile?.full_name || 'Not set'}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
                    <AtSign size={22} strokeWidth={1.5} />
                  </div>
                  <div className="flex-1">
                    <p className="text-[12px] text-zinc-500 dark:text-zinc-400 font-medium">username</p>
                    <p className="font-semibold text-foreground">@{profile?.username || 'Not set'}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
                    <Calendar size={22} strokeWidth={1.5} />
                  </div>
                  <div className="flex-1">
                    <p className="text-[12px] text-zinc-500 dark:text-zinc-400 font-medium">Active From</p>
                    <p className="font-semibold text-foreground">{formatDate(profile?.created_at || '')}</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <FollowListSheet
        open={followSheet !== null}
        onOpenChange={(open) => { if (!open) setFollowSheet(null); }}
        userId={profile?.id ?? null}
        type={followSheet ?? 'followers'}
      />


      <BottomNav />
    </div>
  );
}
