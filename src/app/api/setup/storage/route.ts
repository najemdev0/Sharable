import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { getAuthenticatedUserId } from '@/lib/auth-utils';

const REQUIRED_BUCKETS = [
  {
    name: 'avatars',
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  },
  {
    name: 'covers',
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  },
  {
    name: 'posts',
    fileSizeLimit: 50 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'],
  },
  {
    name: 'stories',
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  },
];

// Called once on app init to ensure required storage buckets exist
async function setupStorage(request: Request) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const supabaseAdmin = getSupabaseAdmin();

  try {
    const { data: buckets, error: listError } = await supabaseAdmin.storage.listBuckets();
    if (listError) throw listError;

    const existing = new Set((buckets ?? []).map((b) => b.name));
    const created: string[] = [];

    for (const bucket of REQUIRED_BUCKETS) {
      if (existing.has(bucket.name)) continue;
      const { error } = await supabaseAdmin.storage.createBucket(bucket.name, {
        public: false,
        allowedMimeTypes: bucket.allowedMimeTypes,
        fileSizeLimit: bucket.fileSizeLimit,
      });
      if (error) throw error;
      created.push(bucket.name);
    }

    return NextResponse.json({
      ok: true,
      message: created.length > 0 ? `Created buckets: ${created.join(', ')}` : 'All storage buckets exist',
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return setupStorage(request);
}

export async function POST(request: Request) {
  return setupStorage(request);
}
