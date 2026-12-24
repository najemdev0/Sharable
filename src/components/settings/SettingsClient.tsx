'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Info,
  Loader2,
  LockKeyhole,
  LogOut,
  SlidersHorizontal,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { resolveAvatarSrc } from '@/lib/avatar';
import { useNavBack } from '@/components/NavigationHistoryProvider';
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
import { SettingsCard } from './ui';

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

type SectionId = 'account' | 'privacy' | 'notifications' | 'preferences' | 'about';

const SECTIONS: Array<{ id: SectionId; label: string; description: string; icon: LucideIcon }> = [
  {
    id: 'account',
    label: 'Account',
    description: 'Profile details, password, and account deletion',
    icon: UserRound,
  },
  {
    id: 'privacy',
    label: 'Privacy & security',
    description: 'Private account, blocked users, and password',
    icon: LockKeyhole,
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'Choose which activity sends you a notification',
    icon: Bell,
  },
  {
    id: 'preferences',
    label: 'Preferences',
    description: 'Theme and how your name appears on posts',
    icon: SlidersHorizontal,
  },
  {
    id: 'about',
    label: 'About Sharable',
    description: 'Policies, guidelines, and app version',
    icon: Info,
  },
];

const NOTIFICATION_LABELS: Record<NotificationKey, string> = {
  likes: 'Like notifications',
  comments: 'Comment notifications',
  reposts: 'Repost notifications',
  followers: 'New follower notifications',
};

function isSectionId(value: string): value is SectionId {
  return SECTIONS.some((section) => section.id === value);
}

export default function SettingsClient({ initialSettings, avatarUrl, appVersion }: SettingsClientProps) {
  const router = useRouter();
  const { goBack } = useNavBack();
  const [settings, setSettings] = useState<SettingsData>(initialSettings);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId | null>(null);
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    const hash = window.location.hash.replace('#', '');
    if (isSectionId(hash)) setActiveSection(hash);
  }, []);

  const openSection = useCallback((id: SectionId) => {
    setActiveSection(id);
    window.history.replaceState(null, '', `${window.location.pathname}#${id}`);
  }, []);

  const closeSection = useCallback(() => {
    setActiveSection(null);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const handleBack = useCallback(() => {
    if (activeSection) closeSection();
    else goBack();
  }, [activeSection, closeSection, goBack]);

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

  const activeSectionMeta = activeSection
    ? SECTIONS.find((section) => section.id === activeSection) ?? null
    : null;
  const avatarSrc = avatarFailed ? null : resolveAvatarSrc(avatarUrl);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-2xl items-center gap-2 px-4 md:px-6">
          <button
            type="button"
            onClick={handleBack}
            aria-label={activeSection ? 'Back to settings' : 'Go back'}
            className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold tracking-tight">
            {activeSectionMeta ? activeSectionMeta.label : 'Settings'}
          </h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 pb-24 pt-24 md:px-6">
        {activeSection === null ? (
          <div className="space-y-5">
            <div className="flex items-center gap-4 rounded-2xl border border-border bg-card px-4 py-4">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt=""
                  className="size-12 shrink-0 rounded-full bg-muted object-cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <UserRound size={22} strokeWidth={1.75} aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold">
                  {settings.fullName.trim() || settings.username}
                </p>
                <p className="truncate text-sm text-muted-foreground">@{settings.username}</p>
              </div>
            </div>

            <SettingsCard className="divide-y divide-border">
              {SECTIONS.map((section) => {
                const Icon = section.icon;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => openSection(section.id)}
                    className="group flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                      <Icon size={19} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{section.label}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        {section.description}
                      </span>
                    </span>
                    <ChevronRight
                      size={18}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    />
                  </button>
                );
              })}
            </SettingsCard>

            <button
              type="button"
              onClick={() => setShowLogoutDialog(true)}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border bg-card text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut size={17} strokeWidth={1.75} aria-hidden="true" />
              Log out
            </button>

            <p className="text-center text-xs text-muted-foreground">Sharable v{appVersion}</p>
          </div>
        ) : (
          <div>
            {activeSection === 'account' && (
              <AccountSection
                fullName={settings.fullName}
                username={settings.username}
                avatarUrl={avatarUrl}
                saving={savingKey === 'profile'}
                onSaveProfile={handleSaveProfile}
              />
            )}
            {activeSection === 'privacy' && (
              <PrivacySection
                isPublic={settings.isPublic}
                savingPrivate={savingKey === 'privacy'}
                onPrivateChange={handlePrivateChange}
              />
            )}
            {activeSection === 'notifications' && (
              <NotificationsSection
                notifications={settings.notifications}
                savingKey={savingKey}
                onToggle={handleNotificationToggle}
              />
            )}
            {activeSection === 'preferences' && <PreferencesSection />}
            {activeSection === 'about' && <AboutSection appVersion={appVersion} />}
          </div>
        )}
      </main>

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
