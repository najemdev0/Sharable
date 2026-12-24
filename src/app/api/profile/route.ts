import { NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/auth-utils';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { IDENTITY_TAGS } from '@/lib/identity-tags';

const RELATIONSHIP_STATUSES = new Set([
  'Single',
  'In a relationship',
  'Engaged',
  'Married',
  "It's complicated",
  'Separated',
  'Divorced',
]);

const GENDERS = new Set(['male', 'female']);
const ORGANIZATION_TYPES = new Set(['Solo', 'Organization']);
const IDENTITY_TAG_SET = new Set(IDENTITY_TAGS);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidStoredImagePath(value: unknown, userId: string): value is string {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (!value.startsWith(`${userId}/`)) return false;
  return /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(value) && !value.includes('..');
}

function isValidDateValue(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  return !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export async function GET(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('profiles')
      .select('*')
      .eq('id', profileId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    return NextResponse.json({ profile: data });
  } catch (error) {
    console.error('[profile] load error:', error);
    return NextResponse.json({ error: 'Failed to load profile' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const profileId = await getAuthenticatedUserId(request);
  if (!profileId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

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
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, account_type')
      .eq('id', profileId)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

    const isBrand = profile.account_type === 'brand';
    const updates: Record<string, unknown> = {};

    if ('fullName' in body) {
      if (typeof body.fullName !== 'string') {
        return NextResponse.json({ error: 'Full name is required' }, { status: 400 });
      }
      const fullName = body.fullName.trim().replace(/\s+/g, ' ');
      if (fullName.length < 1) {
        return NextResponse.json({ error: 'Full name is required' }, { status: 400 });
      }
      if (fullName.length > 50) {
        return NextResponse.json({ error: 'Full name must be 50 characters or fewer' }, { status: 400 });
      }
      updates.full_name = fullName;
    }

    if ('identityTag' in body) {
      const tag = body.identityTag;
      if (tag !== null && (typeof tag !== 'string' || !IDENTITY_TAG_SET.has(tag))) {
        return NextResponse.json({ error: 'Invalid role selected' }, { status: 400 });
      }
      updates.identity_tag = tag;
    }

    if ('avatarUrl' in body) {
      if (!isValidStoredImagePath(body.avatarUrl, profileId)) {
        return NextResponse.json({ error: 'Invalid avatar' }, { status: 400 });
      }
      updates.avatar_url = body.avatarUrl;
    }

    if ('coverUrl' in body) {
      if (!isValidStoredImagePath(body.coverUrl, profileId)) {
        return NextResponse.json({ error: 'Invalid cover photo' }, { status: 400 });
      }
      updates.cover_url = body.coverUrl;
    }

    if (isBrand) {
      if ('description' in body) {
        if (typeof body.description !== 'string' || body.description.length > 115) {
          return NextResponse.json({ error: 'Description must be 115 characters or fewer' }, { status: 400 });
        }
        updates.description = body.description.trim();
      }
      if ('since' in body) {
        const since = body.since;
        if (since !== null && since !== '' && !isValidDateValue(since)) {
          return NextResponse.json({ error: 'Invalid founding date' }, { status: 400 });
        }
        updates.since = since ? since : null;
      }
      if ('orgType' in body) {
        const orgType = body.orgType;
        if (orgType !== null && orgType !== '' && (typeof orgType !== 'string' || !ORGANIZATION_TYPES.has(orgType))) {
          return NextResponse.json({ error: 'Invalid organization type' }, { status: 400 });
        }
        updates.org_type = orgType ? orgType : null;
      }
    } else {
      if ('bio' in body) {
        if (typeof body.bio !== 'string' || body.bio.length > 115) {
          return NextResponse.json({ error: 'Bio must be 115 characters or fewer' }, { status: 400 });
        }
        updates.bio = body.bio.trim();
      }
      if ('dateOfBirth' in body) {
        const dob = body.dateOfBirth;
        if (dob !== null && dob !== '' && !isValidDateValue(dob)) {
          return NextResponse.json({ error: 'Invalid date of birth' }, { status: 400 });
        }
        updates.date_of_birth = dob ? dob : null;
      }
      if ('gender' in body) {
        const gender = body.gender;
        if (gender !== null && gender !== '' && (typeof gender !== 'string' || !GENDERS.has(gender))) {
          return NextResponse.json({ error: 'Invalid gender' }, { status: 400 });
        }
        updates.gender = gender ? gender : null;
      }
      if ('relationshipStatus' in body) {
        const status = body.relationshipStatus;
        if (status !== null && status !== '' && (typeof status !== 'string' || !RELATIONSHIP_STATUSES.has(status))) {
          return NextResponse.json({ error: 'Invalid relationship status' }, { status: 400 });
        }
        updates.relationship_status = status ? status : null;
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid profile fields provided' }, { status: 400 });
    }

    updates.updated_at = new Date().toISOString();

    const { data: updated, error: updateError } = await admin
      .from('profiles')
      .update(updates)
      .eq('id', profileId)
      .select('*')
      .single();

    if (updateError) throw updateError;

    return NextResponse.json({ profile: updated });
  } catch (error: unknown) {
    console.error('[profile] save error:', error);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
