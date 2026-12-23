import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, getSupabasePublic } from '@/lib/supabase/server-client';
import { verifyToken, hashPassword } from '@/lib/auth-utils';

export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get('sb-auth-token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload?.userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return NextResponse.json({ error: 'Current and new password are required' }, { status: 400 });
    }
    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
    }
    if (newPassword.length > 128) {
      return NextResponse.json({ error: 'Password is too long' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const supabasePublic = getSupabasePublic();

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, user_id, username')
      .eq('id', payload.userId)
      .maybeSingle();

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Account not found' }, { status: 404 });
    }

    // Login is backed by Supabase Auth using the synthetic username email.
    const { error: signInError } = await supabasePublic.auth.signInWithPassword({
      email: `${profile.username}@sharable.com`,
      password: currentPassword,
    });

    if (signInError) {
      return NextResponse.json({ error: 'Current password is incorrect' }, { status: 401 });
    }

    const authUserId = profile.user_id || profile.id;
    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
      password: newPassword,
    });

    if (updateError) {
      return NextResponse.json({ error: updateError.message || 'Failed to update password' }, { status: 500 });
    }

    // Keep the legacy bcrypt hash in sync with the new password.
    try {
      const hashed = await hashPassword(newPassword);
      await supabaseAdmin.from('profiles').update({ password_hash: hashed }).eq('id', profile.id);
    } catch (syncError) {
      console.error('[auth/change-password] hash sync error:', syncError);
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[auth/change-password] error:', error);
    return NextResponse.json({ error: 'Failed to change password. Please try again.' }, { status: 500 });
  }
}
