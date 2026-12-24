export function resolveAvatarSrc(avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl) return null;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http') || trimmed.startsWith('/') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  return `/api/media/avatars/${trimmed}`;
}
