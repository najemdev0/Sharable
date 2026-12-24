'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { resolveAvatarSrc } from '@/lib/avatar';
import { Home, Search, PlusSquare, Bell, UserCircle, Settings, Settings2, X, FileText, CircleUser, Hash } from 'lucide-react';
import { CreateBottomSheet } from './CreateBottomSheet';
import { ThemeToggle } from './ThemeToggle';
import { useSearchFilter, type SearchType } from './SearchFilterProvider';

const SEARCH_FILTER_PILLS: { type: Exclude<SearchType, null>; icon: typeof FileText; label: string }[] = [
  { type: 'Posts', icon: FileText, label: 'Posts' },
  { type: 'Users', icon: CircleUser, label: 'Users' },
  { type: 'Hashtags', icon: Hash, label: 'Hashtags' },
  { type: 'Settings', icon: Settings, label: 'Settings' },
];

export function DesktopSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [showFilterPills, setShowFilterPills] = useState(false);
  const { searchType, setSearchType, searchQuery, setSearchQuery } = useSearchFilter();

  useEffect(() => {
    if (pathname !== '/search') setShowFilterPills(false);
  }, [pathname]);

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
    const query = searchQuery.trim();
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
          <div className="relative min-w-0 flex-1">
            <form onSubmit={handleSearch}>
              <label className="sr-only" htmlFor="desktop-search">Search Sharable</label>
              <div className="flex h-11 w-full items-center rounded-full bg-muted pl-4 pr-1.5 transition-colors focus-within:ring-2 focus-within:ring-foreground/20">
                <Search size={19} className="mr-2 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                <input
                  id="desktop-search"
                  name="query"
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={searchType ? `Search ${searchType}...` : 'Search Sharable'}
                  className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
                  >
                    <X size={18} strokeWidth={1.8} />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Search filters"
                  aria-expanded={showFilterPills}
                  onClick={() => setShowFilterPills((open) => !open)}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                    showFilterPills
                      ? 'bg-foreground text-background'
                      : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
                  }`}
                >
                  <Settings2 size={19} strokeWidth={1.8} />
                </button>
              </div>
            </form>

            {showFilterPills && (
              <div className="absolute left-0 top-full z-50 mt-2 flex items-center gap-2 rounded-2xl border border-border bg-background p-2 shadow-lg">
                {SEARCH_FILTER_PILLS.map(({ type, icon: Icon, label }) => {
                  const isActive = searchType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setSearchType((prev) => (prev === type ? null : type))}
                      className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                        isActive
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:border-foreground hover:text-foreground'
                      }`}
                    >
                      <Icon size={16} strokeWidth={1.75} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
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
