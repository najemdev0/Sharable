'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { DesktopSidebar } from './DesktopSidebar';
import { SearchFilterProvider } from './SearchFilterProvider';
import { isNavHidden } from '@/lib/nav-visibility';

export function AuthenticatedAppFrame({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [checked, setChecked] = useState(false);
  const pathname = usePathname();
  const navHidden = isNavHidden(pathname);

  useEffect(() => {
    let active = true;

    fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!active) return;
        setAuthenticated(Boolean(data?.user));
        setChecked(true);
      })
      .catch(() => {
        if (active) setChecked(true);
      });

    return () => {
      active = false;
    };
  }, [pathname]);

  if (!checked || !authenticated) {
    return <SearchFilterProvider>{children}</SearchFilterProvider>;
  }

  return (
    <SearchFilterProvider>
      {!navHidden && <DesktopSidebar />}
      <div className={navHidden ? 'w-full' : 'w-full md:pt-20'}>{children}</div>
    </SearchFilterProvider>
  );
}
