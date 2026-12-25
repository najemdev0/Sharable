'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';

const STATUS_BAR_COLORS = {
  light: '#ffffff',
  dark: '#000000',
} as const;

function applyThemeColor(theme: string | undefined) {
  const resolved: keyof typeof STATUS_BAR_COLORS =
    theme === 'dark' || theme === 'light'
      ? theme
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';

  const color = STATUS_BAR_COLORS[resolved];
  const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));

  if (metas.length === 0) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }

  for (const meta of metas) {
    if (meta.hasAttribute('media')) meta.removeAttribute('media');
    if (meta.content !== color) meta.content = color;
  }
}

export function ThemeColorMeta() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    applyThemeColor(resolvedTheme);

    const observer = new MutationObserver(() => applyThemeColor(resolvedTheme));
    observer.observe(document.head, {
      attributes: true,
      attributeFilter: ['content', 'media'],
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, [resolvedTheme]);

  return null;
}
