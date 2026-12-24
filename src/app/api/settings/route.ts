import { NextResponse } from 'next/server';
import { createToken, getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import {
  NOTIFICATION_PREF_COLUMNS,
  SETTINGS_PROFILE_COLUMNS,
  loadSettingsProfile,
  mapProfileToSettings,
  normalizeUsername,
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

    const updates: Record<string, unknown> = {};
    let nextUsername: string | null = null;

    if ('fullName' in body) {
      const result = validateFullName(body.fullName);
      if (!result.ok) {
        return NextResponse.json({ error: 'error' in result ? result.error : 'Invalid full name' }, { status: 400 });
      }
      updates.full_name = result.value;
    }

    if ('username' in body) {
      const result = normalizeUsername(body.username);
      if (!result.ok) {
        return NextResponse.json({ error: 'error' in result ? result.error : 'Invalid username' }, { status: 400 });
      }
      if (result.value !== profile.username) {
        const { data: existing, error: existingError } = await admin
          .from('profiles')
          .select('id')
          .eq('username', result.value)
          .neq('id', profile.id)
          .maybeSingle();
        if (existingError) throw existingError;
        if (existing) return NextResponse.json({ error: 'That username is already taken' }, { status: 409 });
        nextUsername = result.value;
        updates.username = result.value;
      }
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

    if (nextUsername && profile.user_id) {
      const { error: authError } = await admin.auth.admin.updateUserById(profile.user_id, {
        email: `${nextUsername}@sharable.com`,
        email_confirm: true,
      });
      if (authError) {
        console.error('[settings] auth email update error:', authError.message);
        return NextResponse.json(
          { error: 'That username is not available. Please try another.' },
          { status: 409 }
        );
      }
    }

    const { data: updated, error: updateError } = await admin
      .from('profiles')
      .update(updates)
      .eq('id', profile.id)
      .select(SETTINGS_PROFILE_COLUMNS)
      .single();

    if (updateError || !updated) {
      if (nextUsername && profile.user_id) {
        await admin.auth.admin.updateUserById(profile.user_id, {
          email: `${profile.username}@sharable.com`,
          email_confirm: true,
        });
      }
      throw updateError ?? new Error('Failed to update profile');
    }

    const response = NextResponse.json({
      settings: mapProfileToSettings(updated as SettingsProfile),
    });

    if (nextUsername) {
      const token = await createToken({ userId: profile.id, username: nextUsername });
      response.cookies.set('sb-auth-token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 30,
        path: '/',
      });
    }

    return response;
  } catch (error: any) {
    console.error('[settings] save error:', error);
    return NextResponse.json({ error: 'Failed to save settings. Please try again.' }, { status: 500 });
  }
}
