'use client';

import { usePathname } from 'next/navigation';
import { DesktopSidebar } from './DesktopSidebar';
import { SearchFilterProvider } from './SearchFilterProvider';
import { isNavHidden } from '@/lib/nav-visibility';

export function AuthenticatedAppFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicAuthRoute = pathname === '/' || pathname === '/login' || pathname === '/register';
  const navHidden = isPublicAuthRoute || isNavHidden(pathname);

  return (
    <SearchFilterProvider>
      {!navHidden && <DesktopSidebar />}
      <div className={navHidden ? 'w-full' : 'w-full md:pt-20'}>{children}</div>
    </SearchFilterProvider>
  );
}
