'use client';

import { useEffect, useState } from 'react';
import { AtSign, KeyRound, Loader2, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { SettingsCard, SettingsLinkRow, SettingsSection, inputClass, primaryButtonClass } from './ui';

interface AccountSectionProps {
  fullName: string;
  username: string;
  avatarUrl: string;
  saving: boolean;
  onSaveProfile: (payload: { fullName?: string; username?: string }) => Promise<{ ok: boolean; error?: string }>;
}

function resolveAvatarUrl(avatarUrl: string) {
  if (!avatarUrl) return '';
  if (avatarUrl.startsWith('http') || avatarUrl.startsWith('/')) return avatarUrl;
  return `/api/media/avatars/${avatarUrl}`;
}

export function AccountSection({ fullName, username, avatarUrl, saving, onSaveProfile }: AccountSectionProps) {
  const [name, setName] = useState(fullName);
  const [handle, setHandle] = useState(username);
  const [error, setError] = useState('');

  useEffect(() => {
    setName(fullName);
    setHandle(username);
  }, [fullName, username]);

  const normalizedHandle = handle.trim().toLowerCase().replace(/^@+/, '');
  const nameChanged = name.trim().replace(/\s+/g, ' ') !== fullName;
  const handleChanged = normalizedHandle !== username;
  const dirty = nameChanged || handleChanged;
  const handleValid = /^[a-z0-9_]{3,15}$/.test(normalizedHandle);
  const nameValid = name.trim().length > 0 && name.trim().length <= 50;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (!nameValid) {
      setError('Enter a full name between 1 and 50 characters.');
      return;
    }
    if (!handleValid) {
      setError('Username must be 3–15 characters and use only letters, numbers, and underscores.');
      return;
    }

    const payload: { fullName?: string; username?: string } = {};
    if (nameChanged) payload.fullName = name.trim();
    if (handleChanged) payload.username = normalizedHandle;
    if (Object.keys(payload).length === 0) return;

    const result = await onSaveProfile(payload);
    if (!result.ok) {
      setError(result.error || 'Could not save your profile. Please try again.');
      return;
    }
    toast.success('Profile updated');
  };

  const avatarSrc = resolveAvatarUrl(avatarUrl);

  return (
    <SettingsSection
      id="account"
      title="Account"
      description="Your public profile details and how you sign in to Sharable."
    >
      <SettingsCard>
        <div className="flex items-center gap-4 border-b border-border px-4 py-4">
          {avatarSrc ? (
            <img src={avatarSrc} alt="" className="size-14 shrink-0 rounded-full object-cover bg-muted" />
          ) : (
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserRound size={24} strokeWidth={1.75} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{name.trim() || username}</p>
            <p className="truncate text-sm text-muted-foreground">@{username}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-4 py-4">
          <div className="space-y-1.5">
            <label htmlFor="settings-full-name" className="block text-xs font-medium text-muted-foreground">
              Full name
            </label>
            <input
              id="settings-full-name"
              name="fullName"
              type="text"
              autoComplete="name"
              maxLength={50}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError('');
              }}
              className={inputClass}
              placeholder="Your full name"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="settings-username" className="block text-xs font-medium text-muted-foreground">
              Username
            </label>
            <div className="relative">
              <AtSign
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                id="settings-username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={15}
                value={handle}
                onChange={(event) => {
                  setHandle(event.target.value);
                  if (error) setError('');
                }}
                className={`${inputClass} pl-9`}
                placeholder="username"
                aria-describedby="settings-username-hint"
              />
            </div>
            <p id="settings-username-hint" className="text-xs leading-relaxed text-muted-foreground">
              You sign in with your username. 3–15 characters: letters, numbers, and underscores.
            </p>
          </div>

          {error ? (
            <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end">
            <button type="submit" disabled={!dirty || saving} className={primaryButtonClass}>
              {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </SettingsCard>

      <SettingsCard className="divide-y divide-border">
        <SettingsLinkRow
          icon={KeyRound}
          title="Change password"
          description="Update the password you use to sign in."
          href="/settings/password"
        />
        <SettingsLinkRow
          icon={Trash2}
          title="Delete account"
          description="Permanently delete your account, posts, and data."
          href="/settings/delete-account"
          tone="destructive"
        />
      </SettingsCard>
    </SettingsSection>
  );
}
