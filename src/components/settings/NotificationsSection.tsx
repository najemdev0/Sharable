'use client';

import { Heart, Loader2, MessageCircle, Repeat2, UserPlus, type LucideIcon } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { SettingsCard, SettingsRow, SettingsSection } from './ui';

export type NotificationKey = 'likes' | 'comments' | 'reposts' | 'followers';

const NOTIFICATION_ROWS: Array<{
  key: NotificationKey;
  icon: LucideIcon;
  title: string;
  description: string;
}> = [
  {
    key: 'likes',
    icon: Heart,
    title: 'Likes',
    description: 'When someone likes your post.',
  },
  {
    key: 'comments',
    icon: MessageCircle,
    title: 'Comments',
    description: 'When someone comments on your post.',
  },
  {
    key: 'reposts',
    icon: Repeat2,
    title: 'Reposts',
    description: 'When someone reposts your post.',
  },
  {
    key: 'followers',
    icon: UserPlus,
    title: 'New followers',
    description: 'When someone starts following you.',
  },
];

interface NotificationsSectionProps {
  notifications: Record<NotificationKey, boolean>;
  savingKey: string | null;
  onToggle: (key: NotificationKey, value: boolean) => void;
}

export function NotificationsSection({ notifications, savingKey, onToggle }: NotificationsSectionProps) {
  return (
    <SettingsSection
      id="notifications"
      title="Notifications"
      description="Choose which activity sends you a notification. Changes apply immediately."
    >
      <SettingsCard className="divide-y divide-border">
        {NOTIFICATION_ROWS.map((row) => {
          const saving = savingKey === `notification-${row.key}`;
          return (
            <SettingsRow
              key={row.key}
              icon={row.icon}
              title={row.title}
              description={row.description}
              control={
                <div className="flex items-center gap-2">
                  {saving ? (
                    <Loader2 size={14} className="animate-spin text-muted-foreground" aria-hidden="true" />
                  ) : null}
                  <Switch
                    checked={notifications[row.key]}
                    onCheckedChange={(checked) => onToggle(row.key, checked)}
                    disabled={saving}
                    aria-label={`${row.title} notifications`}
                  />
                </div>
              }
            />
          );
        })}
      </SettingsCard>
    </SettingsSection>
  );
}
