'use client';

import { Suspense, useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { DesktopSidebar } from './DesktopSidebar';
import { SearchFilterProvider } from './SearchFilterProvider';
import { isNavHidden } from '@/lib/nav-visibility';

type WorkspacePane = 'left' | 'right';

function getPane(pathname: string): WorkspacePane {
  return pathname === '/home' || pathname === '/search' || pathname.startsWith('/create') || pathname.startsWith('/post/create')
    ? 'left'
    : 'right';
}

function withPaneMarker(path: string, pane: WorkspacePane): string {
  const [pathname, query = ''] = path.split('?');
  const params = new URLSearchParams(query);
  params.set('workspacePane', pane);
  return `${pathname}?${params.toString()}`;
}

function AppFrameContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const [isEmbeddedFrame, setIsEmbeddedFrame] = useState(false);
  const [leftPath, setLeftPath] = useState('/home');
  const [rightPath, setRightPath] = useState('/profile');

  useEffect(() => {
    setIsEmbeddedFrame(window.self !== window.top);
  }, []);

  useEffect(() => {
    const activePath = `${pathname}${search ? `?${search}` : ''}${window.location.hash}`;
    if (getPane(pathname) === 'left') setLeftPath(activePath);
    else setRightPath(activePath);
  }, [pathname, search]);

  const isPublicAuthRoute = pathname === '/' || pathname === '/login' || pathname === '/register';
  const isWorkspaceFrame = isEmbeddedFrame || searchParams.has('workspacePane');
  const navHidden = isWorkspaceFrame || isPublicAuthRoute || isNavHidden(pathname);
  const activePane = getPane(pathname);

  return (
    <>
      {!navHidden && <DesktopSidebar />}
      {navHidden ? (
        <div className="w-full">{children}</div>
      ) : (
        <>
          <div
            className={`w-full md:fixed md:bottom-0 md:top-20 md:overflow-y-auto ${
              activePane === 'left' ? 'md:left-0 md:w-[60%]' : 'md:left-[60%] md:w-[40%]'
            }`}
          >
            {children}
          </div>
          <aside
            className={`fixed bottom-0 top-20 hidden overflow-hidden border-border bg-background md:block ${
              activePane === 'left' ? 'left-[60%] w-[40%] border-l' : 'left-0 w-[60%] border-r'
            }`}
          >
            <iframe
              key={activePane === 'left' ? rightPath : leftPath}
              src={withPaneMarker(activePane === 'left' ? rightPath : leftPath, activePane === 'left' ? 'right' : 'left')}
              title={activePane === 'left' ? 'Right workspace pane' : 'Left workspace pane'}
              className="h-full w-full border-0 bg-background"
            />
          </aside>
        </>
      )}
    </>
  );
}

export function AuthenticatedAppFrame({ children }: { children: React.ReactNode }) {
  return (
    <SearchFilterProvider>
      <Suspense fallback={<div className="w-full">{children}</div>}>
        <AppFrameContent>{children}</AppFrameContent>
      </Suspense>
    </SearchFilterProvider>
  );
}
