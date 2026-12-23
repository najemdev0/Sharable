// Stories, Communities, and Chat/Messages are temporarily disabled.
// Their routes and APIs are blocked in src/proxy.ts and hidden from the UI.
export const BLOCKED_PAGE_PREFIXES = [
  '/stories',
  '/create/story',
  '/communities',
  '/community',
  '/messages',
  '/chats',
];

export const BLOCKED_API_PREFIXES = [
  '/api/messages',
  '/api/conversations',
  '/api/communities',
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
