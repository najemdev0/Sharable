import { NextResponse } from 'next/server';
import { getAuthenticatedUserId, hashPassword } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { verifyProfilePassword } from '@/lib/server/settings';

export async function POST(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword) {
    return NextResponse.json({ error: 'Current password is required' }, { status: 400 });
  }
  if (newPassword.length < 6) {
    return NextResponse.json({ error: 'New password must be at least 6 characters' }, { status: 400 });
  }
  if (Buffer.byteLength(newPassword, 'utf8') > 72) {
    return NextResponse.json({ error: 'New password is too long' }, { status: 400 });
  }
  if (currentPassword === newPassword) {
    return NextResponse.json({ error: 'New password must be different from your current password' }, { status: 400 });
  }

  try {
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, user_id, username, password_hash')
      .eq('id', profileId)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    if (!profile.user_id) {
      return NextResponse.json({ error: 'This account cannot change its password' }, { status: 400 });
    }

    const isValid = await verifyProfilePassword(profile, currentPassword);
    if (!isValid) {
      return NextResponse.json({ error: 'Current password is incorrect' }, { status: 401 });
    }

    const { error: authError } = await admin.auth.admin.updateUserById(profile.user_id, {
      password: newPassword,
    });
    if (authError) {
      console.error('[settings/password] auth update error:', authError.message);
      return NextResponse.json({ error: 'Could not update password. Please try again.' }, { status: 500 });
    }

    const newHash = await hashPassword(newPassword);
    const { error: hashError } = await admin
      .from('profiles')
      .update({ password_hash: newHash, updated_at: new Date().toISOString() })
      .eq('id', profile.id);

    if (hashError) {
      await admin.auth.admin.updateUserById(profile.user_id, { password: currentPassword }).catch(() => {});
      throw hashError;
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[settings/password] error:', error);
    return NextResponse.json({ error: 'Could not update password. Please try again.' }, { status: 500 });
  }
}
