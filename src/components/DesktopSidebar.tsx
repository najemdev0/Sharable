'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { resolveAvatarSrc } from '@/lib/avatar';
import { Home, Search, PlusSquare, Bell, UserCircle, Settings } from 'lucide-react';
import { CreateBottomSheet } from './CreateBottomSheet';
import { ThemeToggle } from './ThemeToggle';

export function DesktopSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    let active = true;

    const getSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      let user = session?.user as { id?: string; profile?: { avatar_url?: string | null } } | null | undefined;
      if (!user?.id) {
        try {
          const response = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
          const data = response.ok ? await response.json() : null;
          user = data?.user ?? null;
        } catch {
          user = null;
        }
      }
      if (!active || !user?.id) return;
      setUserId(user.id);
      setUserAvatarUrl(resolveAvatarSrc(user.profile?.avatar_url));
    };

    getSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!userId) return;

    const fetchUnreadCount = async () => {
      const { count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('read', false);

      setUnreadCount(count ?? 0);
    };

    fetchUnreadCount();
    const channel = supabase
      .channel('desktop-unread-alerts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, fetchUnreadCount)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = String(form.get('query') || '').trim();
    router.push(query ? `/search?q=${encodeURIComponent(query)}` : '/search');
  };

  const navLinkClass = (href: string) => {
    const active = pathname === href;
    return `flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-colors ${
      active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
    }`;
  };

  const navIconWrapClass = (href: string) => {
    const active = pathname === href;
    return `flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
      active ? 'bg-black/5 dark:bg-white/10' : 'hover:bg-black/5 dark:hover:bg-white/5'
    }`;
  };

  return (
    <>
      <CreateBottomSheet isOpen={showCreateSheet} onClose={() => setShowCreateSheet(false)} />

      <header className="hidden md:flex fixed left-0 right-0 top-0 z-40 h-20 items-center gap-2 border-b border-border bg-background/95 px-6 backdrop-blur">
        <Link href="/home" aria-label="Home" className={navLinkClass('/home')}>
          <span className={navIconWrapClass('/home')}>
            <Home size={21} strokeWidth={pathname === '/home' ? 2.5 : 1.8} fill={pathname === '/home' ? 'currentColor' : 'none'} />
          </span>
        </Link>

        {pathname === '/search' ? (
          <form onSubmit={handleSearch} className="min-w-0 flex-1">
            <label className="sr-only" htmlFor="desktop-search">Search Sharable</label>
            <div className="flex h-11 w-full items-center rounded-full bg-muted px-4 transition-colors focus-within:ring-2 focus-within:ring-foreground/20">
              <Search size={19} className="mr-2 shrink-0 text-muted-foreground" strokeWidth={1.8} />
              <input
                id="desktop-search"
                name="query"
                type="search"
                placeholder="Search Sharable"
                className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
          </form>
        ) : (
          <Link
            href="/search"
            aria-label="Search Sharable"
            className="min-w-0 flex-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex h-11 w-full items-center rounded-full bg-muted px-4 transition-colors hover:bg-muted/80">
              <Search size={19} className="mr-2 shrink-0 text-muted-foreground" strokeWidth={1.8} />
              <span className="min-w-0 flex-1 truncate text-base text-muted-foreground">Search Sharable</span>
            </div>
          </Link>
        )}

        <ThemeToggle />

        <Link
          href="/settings"
          aria-label="Settings"
          title="Settings"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted"
        >
          <Settings size={21} strokeWidth={1.8} />
        </Link>

        <button
          type="button"
          aria-label="Create"
          onClick={() => setShowCreateSheet(true)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted"
        >
          <PlusSquare size={21} strokeWidth={1.8} />
        </button>

        <Link href="/alerts" aria-label="Alerts" className={`${navLinkClass('/alerts')} relative`}>
          <span className={navIconWrapClass('/alerts')}>
            <Bell size={21} strokeWidth={pathname === '/alerts' ? 2.5 : 1.8} fill={pathname === '/alerts' ? 'currentColor' : 'none'} />
          </span>
          {unreadCount > 0 && (
            <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Link>

        <Link href="/profile" aria-label="Profile" className={navLinkClass('/profile')}>
          <span className={navIconWrapClass('/profile')}>
            {userAvatarUrl && !avatarFailed ? (
              <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full">
                <img
                  src={userAvatarUrl}
                  alt=""
                  className="h-full w-full object-cover"
                  onError={() => setAvatarFailed(true)}
                />
              </span>
            ) : (
              <UserCircle
                size={22}
                strokeWidth={pathname === '/profile' ? 2.5 : 1.8}
                fill={pathname === '/profile' ? 'currentColor' : 'none'}
              />
            )}
          </span>
        </Link>
      </header>
    </>
  );
}
