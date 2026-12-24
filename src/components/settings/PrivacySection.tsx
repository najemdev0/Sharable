'use client';

import { Loader2, Lock, ShieldCheck, UserX } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { SettingsCard, SettingsLinkRow, SettingsRow, SettingsSection } from './ui';

interface PrivacySectionProps {
  isPublic: boolean;
  savingPrivate: boolean;
  onPrivateChange: (isPrivate: boolean) => void;
}

export function PrivacySection({ isPublic, savingPrivate, onPrivateChange }: PrivacySectionProps) {
  const isPrivate = !isPublic;

  return (
    <SettingsSection
      id="privacy"
      title="Privacy & security"
      description="Control who can see your posts and keep your account protected."
    >
      <SettingsCard>
        <SettingsRow
          icon={Lock}
          title="Private account"
          description={
            isPrivate
              ? 'Only approved followers can see your posts. Your profile details stay visible.'
              : 'Anyone on Sharable can see your posts. Turn this on to limit your posts to followers.'
          }
          control={
            <div className="flex items-center gap-2">
              {savingPrivate ? (
                <Loader2 size={14} className="animate-spin text-muted-foreground" aria-hidden="true" />
              ) : null}
              <Switch
                checked={isPrivate}
                onCheckedChange={onPrivateChange}
                disabled={savingPrivate}
                aria-label="Private account"
              />
            </div>
          }
        />
      </SettingsCard>

      <SettingsCard className="divide-y divide-border">
        <SettingsLinkRow
          icon={UserX}
          title="Blocked users"
          description="Review and unblock accounts you've blocked."
          href="/settings/blocked"
        />
        <SettingsLinkRow
          icon={ShieldCheck}
          title="Basic account security"
          description="Protect your account with a strong, unique password."
          href="/settings/password"
        />
      </SettingsCard>
    </SettingsSection>
  );
}
