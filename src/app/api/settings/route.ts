import { NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import {
  NOTIFICATION_PREF_COLUMNS,
  SETTINGS_PROFILE_COLUMNS,
  loadSettingsProfile,
  mapProfileToSettings,
  validateFullName,
  type NotificationPrefKey,
  type SettingsProfile,
} from '@/lib/server/settings';

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

export async function GET(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return unauthorized();

  try {
    const profile = await loadSettingsProfile(profileId);
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    return NextResponse.json({ settings: mapProfileToSettings(profile) });
  } catch (error: any) {
    console.error('[settings] load error:', error);
    return NextResponse.json({ error: 'Failed to load settings' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return unauthorized();

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  try {
    const admin = getSupabaseAdmin();
    const profile = await loadSettingsProfile(profileId);
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

    if ('username' in body) {
      return NextResponse.json({ error: 'Username cannot be changed after account creation' }, { status: 400 });
    }

    const updates: Record<string, unknown> = {};

    if ('fullName' in body) {
      const result = validateFullName(body.fullName);
      if (!result.ok) {
        return NextResponse.json({ error: 'error' in result ? result.error : 'Invalid full name' }, { status: 400 });
      }
      updates.full_name = result.value;
    }

    if ('isPublic' in body) {
      if (typeof body.isPublic !== 'boolean') {
        return NextResponse.json({ error: 'Account visibility must be true or false' }, { status: 400 });
      }
      updates.is_public = body.isPublic;
    }

    if ('notifications' in body) {
      const notifications = body.notifications;
      if (!notifications || typeof notifications !== 'object' || Array.isArray(notifications)) {
        return NextResponse.json({ error: 'Invalid notification preferences' }, { status: 400 });
      }
      for (const key of Object.keys(NOTIFICATION_PREF_COLUMNS) as NotificationPrefKey[]) {
        if (!(key in (notifications as Record<string, unknown>))) continue;
        const value = (notifications as Record<string, unknown>)[key];
        if (typeof value !== 'boolean') {
          return NextResponse.json({ error: 'Notification preferences must be true or false' }, { status: 400 });
        }
        updates[NOTIFICATION_PREF_COLUMNS[key]] = value;
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid settings provided' }, { status: 400 });
    }

    const { data: updated, error: updateError } = await admin
      .from('profiles')
      .update(updates)
      .eq('id', profile.id)
      .select(SETTINGS_PROFILE_COLUMNS)
      .single();

    if (updateError || !updated) {
      throw updateError ?? new Error('Failed to update profile');
    }

    return NextResponse.json({
      settings: mapProfileToSettings(updated as SettingsProfile),
    });
  } catch (error: any) {
    console.error('[settings] save error:', error);
    return NextResponse.json({ error: 'Failed to save settings. Please try again.' }, { status: 500 });
  }
}
