'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Bell, Info, Loader2, LockKeyhole, LogOut, SlidersHorizontal, UserRound, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useNavBack } from '@/components/NavigationHistoryProvider';
import { BottomNav } from '@/components/BottomNav';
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
import { AccountSection } from './AccountSection';
import { PrivacySection } from './PrivacySection';
import { NotificationsSection, type NotificationKey } from './NotificationsSection';
import { PreferencesSection } from './PreferencesSection';
import { AboutSection } from './AboutSection';

export interface SettingsData {
  fullName: string;
  username: string;
  isPublic: boolean;
  postDisplayMode: string;
  accountType: string;
  notifications: Record<NotificationKey, boolean>;
}

interface SettingsClientProps {
  initialSettings: SettingsData;
  avatarUrl: string;
  appVersion: string;
}

const NAV_ITEMS: Array<{ id: string; label: string; icon: LucideIcon }> = [
  { id: 'account', label: 'Account', icon: UserRound },
  { id: 'privacy', label: 'Privacy & security', icon: LockKeyhole },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
  { id: 'about', label: 'About Sharable', icon: Info },
];

const NOTIFICATION_LABELS: Record<NotificationKey, string> = {
  likes: 'Like notifications',
  comments: 'Comment notifications',
  reposts: 'Repost notifications',
  followers: 'New follower notifications',
};

export default function SettingsClient({ initialSettings, avatarUrl, appVersion }: SettingsClientProps) {
  const router = useRouter();
  const { goBack } = useNavBack();
  const [settings, setSettings] = useState<SettingsData>(initialSettings);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState('account');
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const sections = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (element): element is HTMLElement => Boolean(element)
    );
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) setActiveSection(visible[0].target.id);
      },
      { rootMargin: '-140px 0px -65% 0px', threshold: 0 }
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const saveSettings = useCallback(
    async (
      patch: Record<string, unknown>,
      key: string,
      successMessage: string
    ): Promise<{ ok: boolean; error?: string }> => {
      setSavingKey(key);
      try {
        const response = await fetch('/api/settings', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(typeof data.error === 'string' ? data.error : 'Could not save changes');
        }
        if (data.settings) setSettings(data.settings as SettingsData);
        toast.success(successMessage);
        return { ok: true };
      } catch (error: any) {
        const message = error?.message || 'Could not save changes. Please try again.';
        toast.error(message);
        return { ok: false, error: message };
      } finally {
        setSavingKey(null);
      }
    },
    []
  );

  const handleSaveProfile = useCallback(
    (payload: { fullName?: string; username?: string }) =>
      saveSettings(payload, 'profile', 'Profile updated'),
    [saveSettings]
  );

  const handlePrivateChange = useCallback(
    (isPrivate: boolean) => {
      if (savingKey === 'privacy') return;
      saveSettings(
        { isPublic: !isPrivate },
        'privacy',
        isPrivate ? 'Your account is now private' : 'Your account is now public'
      );
    },
    [saveSettings, savingKey]
  );

  const handleNotificationToggle = useCallback(
    (key: NotificationKey, value: boolean) => {
      if (savingKey === `notification-${key}`) return;
      saveSettings({ notifications: { [key]: value } }, `notification-${key}`, `${NOTIFICATION_LABELS[key]} turned ${value ? 'on' : 'off'}`);
    },
    [saveSettings, savingKey]
  );

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await supabase.auth.signOut();
      router.push('/');
      router.refresh();
    } catch {
      setLoggingOut(false);
      toast.error('Could not log out. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/90 backdrop-blur md:top-20">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 md:px-8">
          <button
            type="button"
            onClick={() => goBack()}
            aria-label="Go back"
            className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold tracking-tight">Settings</h1>
          <button
            type="button"
            onClick={() => setShowLogoutDialog(true)}
            className="hidden h-9 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:inline-flex"
          >
            <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
            Log out
          </button>
        </div>
      </header>

      <nav
        aria-label="Settings sections"
        className="fixed inset-x-0 top-16 z-30 border-b border-border bg-background/90 backdrop-blur md:hidden"
      >
        <div className="flex gap-2 overflow-x-auto px-4 py-2.5">
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={active ? 'location' : undefined}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'bg-foreground text-background'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </div>
      </nav>

      <div className="mx-auto w-full max-w-6xl px-4 pb-40 pt-32 md:px-8 md:pb-16 md:pt-24">
        <div className="md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
          <aside className="hidden md:block" aria-hidden="true" />
          <div
            className="fixed top-40 hidden w-[220px] space-y-6 md:block"
            style={{ left: 'max(2rem, calc((100vw - 72rem) / 2 + 2rem))' }}
          >
            <div className="space-y-6">
              <nav aria-label="Settings sections" className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      aria-current={active ? 'location' : undefined}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? 'bg-muted text-foreground'
                          : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                      }`}
                    >
                      <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
                      {item.label}
                    </a>
                  );
                })}
              </nav>
              <p className="px-3 text-xs leading-relaxed text-muted-foreground">
                Signed in as <span className="font-medium text-foreground">@{settings.username}</span>
              </p>
            </div>
          </div>

          <main className="min-w-0 space-y-10">
            <AccountSection
              fullName={settings.fullName}
              username={settings.username}
              avatarUrl={avatarUrl}
              saving={savingKey === 'profile'}
              onSaveProfile={handleSaveProfile}
            />
            <PrivacySection
              isPublic={settings.isPublic}
              savingPrivate={savingKey === 'privacy'}
              onPrivateChange={handlePrivateChange}
            />
            <NotificationsSection
              notifications={settings.notifications}
              savingKey={savingKey}
              onToggle={handleNotificationToggle}
            />
            <PreferencesSection />
            <AboutSection appVersion={appVersion} />
          </main>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-16 z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => setShowLogoutDialog(true)}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-border bg-card text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut size={17} strokeWidth={1.75} aria-hidden="true" />
          Log out
        </button>
      </div>

      <BottomNav />

      <AlertDialog open={showLogoutDialog} onOpenChange={setShowLogoutDialog}>
        <AlertDialogContent className="rounded-2xl border border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Log out of Sharable?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              You&apos;ll need to enter your username and password to sign in again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={loggingOut}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-xl bg-primary text-primary-foreground hover:opacity-90"
            >
              {loggingOut ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              {loggingOut ? 'Logging out…' : 'Log out'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
