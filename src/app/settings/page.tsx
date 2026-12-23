'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useNavBack } from '@/components/NavigationHistoryProvider';
import { useTheme } from 'next-themes';
import { supabase } from '@/lib/supabase';
import { BottomNav } from '@/components/BottomNav';
import { useScrollDirection } from '@/hooks/use-scroll-direction';
import {
  ArrowLeft,
  Bell,
  Moon,
  Sun,
  Lock,
  LogOut,
  ChevronRight,
  UserCircle,
  Check,
  IdCard,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { usePostDisplay } from '@/components/PostDisplayProvider';
import type { PostDisplayMode } from '@/lib/post-display';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Switch } from '@/components/ui/switch';

const POST_DISPLAY_OPTIONS: { value: PostDisplayMode; label: string; example: string }[] = [
  { value: 'full_name', label: 'Full name', example: 'Rahim Uddin' },
  { value: 'username', label: 'Username', example: '@rahim' },
  { value: 'both', label: 'Both', example: 'Rahim Uddin (@rahim)' },
];

export default function SettingsPage() {
  const isHeaderVisible = useScrollDirection();
  const router = useRouter();
  const { goBack } = useNavBack();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const { mode: postDisplayMode, setMode: setPostDisplayMode, saving: savingPostDisplay } = usePostDisplay();

  useEffect(() => {
    setMounted(true);
  }, []);

  const handlePostDisplayChange = async (mode: PostDisplayMode) => {
    if (mode === postDisplayMode || savingPostDisplay) return;
    const saved = await setPostDisplayMode(mode);
    if (saved) toast.success('Post card display updated');
    else toast.error('Could not save your preference. Please try again.');
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/');
  };

  const rowClass = 'flex items-center justify-between p-4 bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl border border-black/5 dark:border-white/5 transition-colors';
  const iconWrapClass = 'w-10 h-10 bg-zinc-200 dark:bg-zinc-800 rounded-full flex items-center justify-center shrink-0';

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-black dark:selection:bg-white selection:text-white dark:selection:text-black">
      <header className={`fixed top-0 left-0 right-0 z-50 px-4 h-16 flex items-center bg-background transition-transform duration-300 ${isHeaderVisible ? 'translate-y-0' : '-translate-y-full'}`}>
        <div className="absolute left-4">
          <Link href="/home" aria-label="Back" className="p-2 -ml-2 hover:bg-black/10 dark:hover:bg-white/10 rounded-full transition-colors flex items-center justify-center" onClick={(e) => { e.preventDefault(); goBack(); }}>
            <ArrowLeft size={24} strokeWidth={1.5} />
          </Link>
        </div>
        <div className="flex-1 text-center">
          <span className="font-bold text-2xl">Settings</span>
        </div>
      </header>

      <main className="w-full pt-16 pb-20">
        <div className="p-4 space-y-2">
          <Link
            href="/profile/edit"
            className={`${rowClass} hover:bg-zinc-200 dark:hover:bg-zinc-800/50`}
          >
            <div className="flex items-center gap-3">
              <div className={iconWrapClass}>
                <UserCircle size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
              </div>
              <div>
                <p className="font-medium">Edit Profile</p>
                <p className="text-sm text-zinc-500">Photo, name, username and bio</p>
              </div>
            </div>
            <ChevronRight size={24} strokeWidth={1.5} className="text-zinc-500" />
          </Link>

          <div className={rowClass}>
            <div className="flex items-center gap-3">
              <div className={iconWrapClass}>
                <Bell size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
              </div>
              <div>
                <p className="font-medium">Alerts</p>
                <p className="text-sm text-zinc-500">In-app notifications</p>
              </div>
            </div>
            <Switch
              checked={alertsEnabled}
              onCheckedChange={setAlertsEnabled}
              className="data-[state=checked]:bg-black dark:data-[state=checked]:bg-white"
            />
          </div>

          <div className={rowClass}>
            <div className="flex items-center gap-3">
              <div className={iconWrapClass}>
                {mounted && theme === 'dark' ? (
                  <Moon size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
                ) : (
                  <Sun size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
                )}
              </div>
              <div>
                <p className="font-medium">Dark Mode</p>
                <p className="text-sm text-zinc-500">Use dark theme</p>
              </div>
            </div>
            <Switch
              checked={mounted ? theme === 'dark' : true}
              onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
              className="data-[state=checked]:bg-black dark:data-[state=checked]:bg-white"
            />
          </div>

          <section className="p-4 bg-zinc-100 dark:bg-zinc-900/50 rounded-2xl border border-black/5 dark:border-white/5">
            <div className="flex items-center gap-3 mb-3">
              <div className={iconWrapClass}>
                <IdCard size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
              </div>
              <div>
                <p className="font-medium">Post Card Display</p>
                <p className="text-sm text-zinc-500">Choose how your name shows on your posts</p>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-label="Post card name display"
              className="flex flex-col gap-2"
              onKeyDown={(event) => {
                if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) return;
                event.preventDefault();
                const currentIndex = POST_DISPLAY_OPTIONS.findIndex((option) => option.value === postDisplayMode);
                const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
                const nextIndex = (currentIndex + delta + POST_DISPLAY_OPTIONS.length) % POST_DISPLAY_OPTIONS.length;
                handlePostDisplayChange(POST_DISPLAY_OPTIONS[nextIndex].value);
                const radios = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
                radios[nextIndex]?.focus();
              }}
            >
              {POST_DISPLAY_OPTIONS.map((option) => {
                const active = postDisplayMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    disabled={savingPostDisplay}
                    onClick={() => handlePostDisplayChange(option.value)}
                    className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left border transition-colors disabled:opacity-60 ${
                      active
                        ? 'border-foreground bg-background'
                        : 'border-transparent bg-background/60 hover:bg-background'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="block text-xs text-zinc-500 truncate">{option.example}</span>
                    </span>
                    {active && <Check size={18} strokeWidth={2} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>

          <Link
            href="/settings/password"
            className={`${rowClass} hover:bg-zinc-200 dark:hover:bg-zinc-800/50`}
          >
            <div className="flex items-center gap-3">
              <div className={iconWrapClass}>
                <Lock size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
              </div>
              <div>
                <p className="font-medium">Change Password</p>
                <p className="text-sm text-zinc-500">Update your password</p>
              </div>
            </div>
            <ChevronRight size={24} strokeWidth={1.5} className="text-zinc-500" />
          </Link>

          <button
            onClick={() => setShowLogoutDialog(true)}
            className={`w-full ${rowClass} hover:bg-zinc-200 dark:hover:bg-zinc-800/50`}
          >
            <div className="flex items-center gap-3">
              <div className={iconWrapClass}>
                <LogOut size={24} strokeWidth={1.5} className="text-zinc-500 dark:text-zinc-400" />
              </div>
              <div className="text-left">
                <p className="font-medium">Logout</p>
                <p className="text-sm text-zinc-500">Sign out of your account</p>
              </div>
            </div>
            <ChevronRight size={24} strokeWidth={1.5} className="text-zinc-500" />
          </button>
        </div>
      </main>

      <BottomNav />

      <AlertDialog open={showLogoutDialog} onOpenChange={setShowLogoutDialog}>
        <AlertDialogContent className="bg-white dark:bg-zinc-900 border-black/5 dark:border-white/5 rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Logout</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to logout?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLogout}
              className="bg-black dark:bg-white text-white dark:text-black rounded-xl"
            >
              Logout
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
