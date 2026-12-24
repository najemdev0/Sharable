import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyToken } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { SETTINGS_PROFILE_COLUMNS, mapProfileToSettings, type SettingsProfile } from '@/lib/server/settings';
import SettingsClient from '@/components/settings/SettingsClient';
import packageJson from '../../../package.json';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Settings',
};

type SettingsProfileWithAvatar = SettingsProfile & { avatar_url: string | null };

export default async function SettingsPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get('sb-auth-token')?.value;
  if (!token) redirect('/');

  const payload = await verifyToken(token);
  if (!payload?.userId || typeof payload.userId !== 'string') redirect('/');

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin
    .from('profiles')
    .select(`${SETTINGS_PROFILE_COLUMNS}, avatar_url`)
    .eq('id', payload.userId)
    .maybeSingle();

  if (!profile) redirect('/');

  const typedProfile = profile as SettingsProfileWithAvatar;

  return (
    <SettingsClient
      initialSettings={mapProfileToSettings(typedProfile)}
      avatarUrl={typedProfile.avatar_url || ''}
      appVersion={packageJson.version}
    />
  );
}
