'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import imageCompression from 'browser-image-compression';
import { supabase } from '@/lib/supabase';
import { useNavBack } from '@/components/NavigationHistoryProvider';
import { ArrowLeft, AtSign, Camera, Trash2, UserCircle } from 'lucide-react';
import { Loader } from '@/components/ui/loader';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';

interface EditableProfile {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
}

export default function EditProfilePage() {
  const router = useRouter();
  const { goBack } = useNavBack();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [profile, setProfile] = useState<EditableProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [newAvatar, setNewAvatar] = useState<File | null>(null);
  const [deleteAvatar, setDeleteAvatar] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          router.push('/login');
          return;
        }
        const { data } = await supabase
          .from('profiles')
          .select('id, username, full_name, avatar_url, bio')
          .eq('id', user.id)
          .maybeSingle();

        if (data) {
          setProfile(data);
          setFullName(data.full_name || '');
          setBio(data.bio || '');
          if (data.avatar_url) setAvatarPreview(`/api/media/avatars/${data.avatar_url}`);
        }
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [router]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file');
      return;
    }
    const loadingToast = toast.loading('Processing photo...');
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 512,
        useWebWorker: true,
      });
      const processed = new File([compressed], file.name.replace(/\.[^.]+$/, '.webp'), { type: compressed.type });
      setNewAvatar(processed);
      setDeleteAvatar(false);
      setAvatarPreview(URL.createObjectURL(processed));
      toast.success('Photo ready', { id: loadingToast });
    } catch {
      toast.error('Failed to process photo', { id: loadingToast });
    }
  };

  const handleDeleteAvatar = () => {
    setNewAvatar(null);
    setAvatarPreview(null);
    setDeleteAvatar(true);
  };

  const handleSave = async () => {
    if (!profile || saving) return;
    if (!fullName.trim()) {
      toast.error('Full name is required');
      return;
    }

    setSaving(true);
    try {
      let avatarUrl = profile.avatar_url || '';
      if (deleteAvatar) {
        avatarUrl = '';
      } else if (newAvatar) {
        const fd = new FormData();
        fd.append('file', newAvatar);
        fd.append('bucket', 'avatars');
        const uploadRes = await fetch('/api/upload', { method: 'POST', body: fd });
        if (!uploadRes.ok) throw new Error('Avatar upload failed');
        const uploadData = await uploadRes.json();
        avatarUrl = uploadData.path;
      }

      const response = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          full_name: fullName.trim(),
          bio: bio.trim(),
          avatar_url: avatarUrl,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to save profile');

      toast.success('Profile updated successfully!');
      router.push('/profile');
    } catch (error: any) {
      console.error('Error updating profile:', error);
      toast.error(error?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <header className="h-16 flex items-center px-4 border-b border-black/5 dark:border-white/5">
          <Skeleton className="w-6 h-6 rounded-md bg-zinc-200 dark:bg-zinc-800" />
          <Skeleton className="ml-3 h-5 w-32 rounded-md bg-zinc-200 dark:bg-zinc-800" />
        </header>
        <main className="p-4 space-y-4">
          <div className="flex flex-col items-center gap-3 py-6">
            <Skeleton className="w-24 h-24 rounded-full bg-zinc-200 dark:bg-zinc-800" />
            <Skeleton className="h-4 w-24 rounded-md bg-zinc-200 dark:bg-zinc-800" />
          </div>
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-2xl bg-zinc-100 dark:bg-zinc-900" />
          ))}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-black dark:selection:bg-white selection:text-white dark:selection:text-black">
      <header className="sticky top-0 z-40 h-16 flex items-center justify-between px-4 bg-background border-b border-black/5 dark:border-white/5">
        <Link
          href="/profile"
          aria-label="Back to profile"
          onClick={(e) => { e.preventDefault(); goBack(); }}
          className="p-2 -ml-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <ArrowLeft size={22} strokeWidth={1.5} />
        </Link>
        <h1 className="font-bold text-lg">Edit Profile</h1>
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-5 h-9 rounded-full bg-black dark:bg-white text-white dark:text-black text-sm font-bold disabled:opacity-50 flex items-center justify-center"
        >
          {saving ? <Loader centered={false} className="text-current" /> : 'Save'}
        </button>
      </header>

      <main className="max-w-xl mx-auto w-full px-4 py-6 space-y-5">
        {/* Profile photo */}
        <section className="bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl border border-black/5 dark:border-white/5 p-5 flex flex-col items-center gap-3">
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            onChange={handleAvatarChange}
            className="hidden"
          />
          <div className="relative">
            <div className="w-24 h-24 rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center">
              {avatarPreview ? (
                <img src={avatarPreview} alt="Profile photo" className="w-full h-full object-cover" />
              ) : (
                <UserCircle size={56} strokeWidth={1} className="text-zinc-400 dark:text-zinc-600" />
              )}
            </div>
            <button
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Change profile photo"
              className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-black dark:bg-white text-white dark:text-black flex items-center justify-center border-2 border-background"
            >
              <Camera size={16} strokeWidth={2} />
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => avatarInputRef.current?.click()}
              className="text-sm font-semibold hover:underline underline-offset-4"
            >
              Change photo
            </button>
            {avatarPreview && (
              <button
                onClick={handleDeleteAvatar}
                className="text-sm font-semibold text-red-500 hover:underline underline-offset-4 flex items-center gap-1"
              >
                <Trash2 size={14} /> Remove
              </button>
            )}
          </div>
          <p className="text-xs text-zinc-500">JPG, PNG or WebP. We resize it for you.</p>
        </section>

        {/* Full name */}
        <section className="bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl border border-black/5 dark:border-white/5 p-4">
          <label htmlFor="full-name" className="block text-sm font-medium text-zinc-500 dark:text-zinc-400 mb-2">
            Full Name
          </label>
          <input
            id="full-name"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            maxLength={50}
            placeholder="Your full name"
            className="w-full px-4 py-3 bg-background border border-black/10 dark:border-white/10 rounded-xl text-foreground outline-none focus:ring-2 focus:ring-foreground/20"
          />
        </section>

        {/* Username (read-only) */}
        <section className="bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl border border-black/5 dark:border-white/5 p-4">
          <label htmlFor="username" className="block text-sm font-medium text-zinc-500 dark:text-zinc-400 mb-2">
            Username
          </label>
          <div className="relative">
            <AtSign size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              id="username"
              type="text"
              value={profile?.username || ''}
              readOnly
              className="w-full pl-10 pr-4 py-3 bg-background/60 border border-black/10 dark:border-white/10 rounded-xl text-zinc-500 outline-none cursor-not-allowed"
            />
          </div>
          <p className="text-xs text-zinc-500 mt-2">Username cannot be changed.</p>
        </section>

        {/* Bio */}
        <section className="bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl border border-black/5 dark:border-white/5 p-4">
          <div className="flex items-center justify-between mb-2">
            <label htmlFor="bio" className="block text-sm font-medium text-zinc-500 dark:text-zinc-400">
              Bio
            </label>
            <span className="text-xs text-zinc-400">{bio.length}/160</span>
          </div>
          <textarea
            id="bio"
            value={bio}
            onChange={(e) => setBio(e.target.value.slice(0, 160))}
            rows={4}
            placeholder="Tell people a little about yourself"
            className="w-full px-4 py-3 bg-background border border-black/10 dark:border-white/10 rounded-xl text-foreground outline-none focus:ring-2 focus:ring-foreground/20 resize-none"
          />
        </section>
      </main>
    </div>
  );
}
