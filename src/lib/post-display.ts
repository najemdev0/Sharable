export type PostDisplayMode = 'full_name' | 'username' | 'both';

export const POST_DISPLAY_MODES: PostDisplayMode[] = ['full_name', 'username', 'both'];

export function isPostDisplayMode(value: unknown): value is PostDisplayMode {
  return value === 'full_name' || value === 'username' || value === 'both';
}

export function formatPostDisplayName(
  user: { full_name?: string | null; username?: string | null },
  mode: PostDisplayMode
): string {
  const fullName = (user.full_name || '').trim();
  const handle = user.username ? `@${user.username}` : '';

  if (mode === 'username') return handle || fullName || 'User';
  if (mode === 'both') {
    if (fullName && handle) return `${fullName} (${handle})`;
    return fullName || handle || 'User';
  }
  return fullName || handle || 'User';
}
