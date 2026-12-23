// Features kept out of the first public MVP. Their code stays in the repo,
// but these prefixes are blocked by src/proxy.ts and hidden from navigation.
export const BLOCKED_PAGE_PREFIXES = [
  '/messages',
  '/chats',
  '/stories',
  '/create/story',
  '/communities',
  '/community',
  '/connect',
  '/settings/blocked',
  '/settings/deactivate',
];

export const BLOCKED_API_PREFIXES = [
  '/api/messages',
  '/api/conversations',
  '/api/communities',
  '/api/drive',
  '/api/presence',
  '/api/repost',
  '/api/push-notify',
  '/api/push-subscribe',
  '/api/account/type',
  '/api/setup',
  '/api/auth/confirm',
  '/api/auth/verify-password',
];

function matchesPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isBlockedPage(pathname: string) {
  return BLOCKED_PAGE_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

export function isBlockedApi(pathname: string) {
  return BLOCKED_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}
