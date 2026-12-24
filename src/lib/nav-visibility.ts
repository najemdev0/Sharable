const HIDDEN_EXACT = new Set([
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms-of-service',
  '/community-guidelines',
  '/profile/edit',
  '/create',
  '/post/create',
  '/communities/create',
  '/stories/create',
]);

const HIDDEN_PREFIXES = ['/settings', '/create/', '/stories/view'];

export function isNavHidden(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (HIDDEN_EXACT.has(pathname)) return true;
  if (HIDDEN_PREFIXES.some((prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix))) {
    return true;
  }
  if (/^\/(community|communities)\/[^/]+\/settings(?:\/|$)/.test(pathname)) return true;
  if (/^\/[^/]+\/post\/[^/]+/.test(pathname)) return true;
  return false;
}
