import { comparePassword } from '@/lib/auth-utils';
import { getSupabaseAdmin, getSupabasePublic } from '@/lib/supabase/server-client';

export const NOTIFICATION_PREF_COLUMNS = {
  likes: 'notify_likes',
  comments: 'notify_comments',
  reposts: 'notify_reposts',
  followers: 'notify_followers',
} as const;

export type NotificationPrefKey = keyof typeof NOTIFICATION_PREF_COLUMNS;

export interface NotificationPreferences {
  likes: boolean;
  comments: boolean;
  reposts: boolean;
  followers: boolean;
}

export interface SettingsProfile {
  id: string;
  user_id: string | null;
  username: string;
  full_name: string | null;
  is_public: boolean | null;
  post_display_mode: string | null;
  account_type: string | null;
  notify_likes: boolean | null;
  notify_comments: boolean | null;
  notify_reposts: boolean | null;
  notify_followers: boolean | null;
}

export const SETTINGS_PROFILE_COLUMNS =
  'id, user_id, username, full_name, is_public, post_display_mode, account_type, notify_likes, notify_comments, notify_reposts, notify_followers';

export function mapProfileToSettings(profile: SettingsProfile) {
  return {
    fullName: profile.full_name ?? '',
    username: profile.username,
    isPublic: profile.is_public !== false,
    postDisplayMode: profile.post_display_mode || 'full_name',
    accountType: profile.account_type || 'personal',
    notifications: {
      likes: profile.notify_likes !== false,
      comments: profile.notify_comments !== false,
      reposts: profile.notify_reposts !== false,
      followers: profile.notify_followers !== false,
    } satisfies NotificationPreferences,
  };
}

export function validateFullName(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: 'Full name is required' };
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 1) return { ok: false, error: 'Full name is required' };
  if (trimmed.length > 50) return { ok: false, error: 'Full name must be 50 characters or fewer' };
  return { ok: true, value: trimmed };
}

export function normalizeUsername(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: 'Username is required' };
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,15}$/.test(normalized)) {
    return {
      ok: false,
      error: 'Username must be 3–15 characters and use only letters, numbers, and underscores',
    };
  }
  return { ok: true, value: normalized };
}

export async function verifyProfilePassword(
  profile: { username: string; password_hash?: string | null },
  password: string
): Promise<boolean> {
  if (!password) return false;

  if (profile.password_hash) {
    try {
      return await comparePassword(password, profile.password_hash);
    } catch {
      return false;
    }
  }

  try {
    const supabasePublic = getSupabasePublic();
    const { error } = await supabasePublic.auth.signInWithPassword({
      email: `${profile.username}@sharable.com`,
      password,
    });
    return !error;
  } catch {
    return false;
  }
}

export async function loadSettingsProfile(profileId: string) {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from('profiles')
    .select(SETTINGS_PROFILE_COLUMNS)
    .eq('id', profileId)
    .maybeSingle();

  if (error) throw error;
  return (data as SettingsProfile | null) ?? null;
}
