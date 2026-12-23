'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useRouter, usePathname } from 'next/navigation';

export default function RealtimeNotifications() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useEffect(() => {
    let cancelled = false;
    let previousCount: number | null = null;
    let interval: ReturnType<typeof setInterval> | undefined;

    const checkUnread = async () => {
      try {
        const response = await fetch('/api/notifications?count=unread', {
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) return;
        const data = await response.json();
        if (cancelled || typeof data.count !== 'number') return;

        if (previousCount !== null && data.count > previousCount && pathnameRef.current !== '/alerts') {
          toast('You have new activity on your posts', {
            action: {
              label: 'View',
              onClick: () => router.push('/alerts'),
            },
          });
        }
        previousCount = data.count;
      } catch {
        // best-effort polling
      }
    };

    checkUnread();
    interval = setInterval(checkUnread, 30000);

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
    };
  }, [router]);

  return null;
}
