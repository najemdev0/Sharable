'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isPostDisplayMode, type PostDisplayMode } from '@/lib/post-display';

interface PostDisplayContextValue {
  mode: PostDisplayMode;
  saving: boolean;
  setMode: (mode: PostDisplayMode) => Promise<boolean>;
}

const PostDisplayContext = createContext<PostDisplayContextValue>({
  mode: 'full_name',
  saving: false,
  setMode: async () => false,
});

export function PostDisplayProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<PostDisplayMode>('full_name');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/account/post-display', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && isPostDisplayMode(data?.mode)) setModeState(data.mode);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback(
    async (next: PostDisplayMode) => {
      if (!isPostDisplayMode(next)) return false;
      const previous = mode;
      setModeState(next);
      setSaving(true);
      try {
        const res = await fetch('/api/account/post-display', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: next }),
        });
        if (!res.ok) throw new Error('Failed to save preference');
        return true;
      } catch {
        setModeState(previous);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [mode]
  );

  const value = useMemo(() => ({ mode, saving, setMode }), [mode, saving, setMode]);

  return <PostDisplayContext.Provider value={value}>{children}</PostDisplayContext.Provider>;
}

export function usePostDisplay() {
  return useContext(PostDisplayContext);
}
