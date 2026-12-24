import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server-client';
import { verifyToken } from '@/lib/auth-utils';

export const maxDuration = 60;

export const runtime = 'nodejs';

const ALLOWED_BUCKETS = new Set(['posts', 'avatars', 'covers', 'stories']);
const MAX_UPLOAD_SIZE = 50 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const VIDEO_TYPES: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

function extensionForMimeType(bucket: string, mimeType: string): string | null {
  if (mimeType in IMAGE_TYPES) return IMAGE_TYPES[mimeType];
  if (bucket === 'posts' && mimeType in VIDEO_TYPES) return VIDEO_TYPES[mimeType];
  return null;
}

export async function POST(request: NextRequest) {
  const supabaseAdmin = getSupabaseAdmin();
  const token = request.cookies.get('sb-auth-token')?.value;

  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const payload = await verifyToken(token);
  if (!payload || typeof payload.userId !== 'string') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid upload data' }, { status: 400 });
  }

  const file = formData.get('file') as File | null;
  const bucket = (formData.get('bucket') as string) || 'posts';

  if (!file || typeof file === 'string') {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }

  if (!ALLOWED_BUCKETS.has(bucket)) {
    return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 });
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_SIZE) {
    return NextResponse.json({ error: 'File is empty or too large' }, { status: 400 });
  }

  const fileExt = extensionForMimeType(bucket, file.type);
  if (!fileExt) {
    return NextResponse.json({ error: 'Unsupported file type' }, { status: 400 });
  }

  const fileName = `${payload.userId}/${Date.now()}-${Math.random().toString(36).substring(2, 10)}.${fileExt}`;

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const { error } = await supabaseAdmin.storage
    .from(bucket)
    .upload(fileName, buffer, { contentType: file.type, upsert: false });

  if (error) {
    console.error('[upload] storage error:', error.message);
    return NextResponse.json({ error: 'Upload failed. Please try again.' }, { status: 500 });
  }

  // Return a proxy URL so the raw Supabase storage URL is never exposed to the client
  const url = `/api/media/${bucket}/${fileName}`;
  return NextResponse.json({ url, path: fileName });
}
