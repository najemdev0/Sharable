import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { isBlockedApi, isBlockedPage } from '@/lib/mvp';

function getJwtSecret() {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error('JWT_SECRET environment variable is required.');
  return new TextEncoder().encode(value);
}

const publicPaths = [
  '/',
  '/login',
  '/register',
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms-of-service',
  '/community-guidelines',
  '/favicon.ico',
  '/manifest.json',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/google',
  '/api/auth/session',
  '/api/auth/logout',
];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Non-MVP APIs are disabled for the first public release.
  if (isBlockedApi(pathname)) {
    return NextResponse.json({ error: 'This feature is not available.' }, { status: 404 });
  }

  // Skip public paths and static files
  if (
    publicPaths.includes(pathname) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get('sb-auth-token')?.value;
  const isApiRequest = pathname.startsWith('/api/');

  if (!token) {
    if (isApiRequest) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.redirect(new URL('/', req.url));
  }

  try {
    await jwtVerify(token, getJwtSecret());
  } catch (error) {
    // If token is invalid, redirect to landing page (or 401 for API requests)
    if (isApiRequest) {
      const response = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      response.cookies.delete('sb-auth-token');
      return response;
    }
    const response = NextResponse.redirect(new URL('/', req.url));
    response.cookies.delete('sb-auth-token');
    return response;
  }

  // Signed-in users are sent back to the feed when they open a disabled page.
  if (isBlockedPage(pathname)) {
    return NextResponse.redirect(new URL('/home', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
