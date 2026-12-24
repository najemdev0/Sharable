'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted && resolvedTheme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full bg-muted transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <Sun
        size={13}
        strokeWidth={2}
        aria-hidden="true"
        className={`pointer-events-none absolute left-1.5 transition-colors ${
          isDark ? 'text-muted-foreground' : 'text-foreground'
        }`}
      />
      <Moon
        size={13}
        strokeWidth={2}
        aria-hidden="true"
        className={`pointer-events-none absolute right-1.5 transition-colors ${
          isDark ? 'text-foreground' : 'text-muted-foreground'
        }`}
      />
      <span
        aria-hidden="true"
        className={`relative z-10 inline-block size-5 rounded-full bg-background shadow-sm transition-transform ${
          isDark ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}
