'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { resolveAvatarSrc } from '@/lib/avatar';
import { isNavHidden } from '@/lib/nav-visibility';
import { Home, Search, PlusSquare, Bell, UserCircle } from 'lucide-react';
import { CreateBottomSheet } from './CreateBottomSheet';


export function BottomNav() {
  const pathname = usePathname();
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
        } catch (e) {
          console.error('Failed to get session in BottomNav', e);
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

    const fetchUnreadCount = async () => {
      if (!userId) return;
      try {
        // Fetch unread alerts count instead of messages
        const { count, error } = await supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('read', false);
        
        if (!error && count !== null) {
          setUnreadCount(count);
        }
      } catch (error) {
        console.error('Error fetching unread count:', error);
      }
    };

    useEffect(() => {
      if (!userId) return;
      fetchUnreadCount();

      // Subscribe to new alerts
      const channel = supabase
        .channel('unread_alerts')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'notifications',
          },
          () => fetchUnreadCount()
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }, [userId]);

    if (isNavHidden(pathname)) return null;

    const navItems = [
      { href: '/home', icon: Home },
      { href: '/search', icon: Search },
      { href: null, icon: PlusSquare, action: 'create' },
      { href: '/alerts', icon: Bell },
      { href: '/profile', icon: UserCircle, isProfile: true },
    ];

      return (
          <>
            <CreateBottomSheet isOpen={showCreateSheet} onClose={() => setShowCreateSheet(false)} />
            {/* Bottom navigation on mobile; top navigation after login on desktop. */}
            <nav className="fixed bottom-0 left-0 right-0 z-[60] box-content bg-background h-16 border-t border-border pb-[env(safe-area-inset-bottom)] md:hidden">
              <div className="flex items-center justify-between px-4 h-full">
                {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.href !== null && pathname === item.href;

              const handleClick = (e: React.MouseEvent) => {
                if ((item as any).action === 'create') {
                  e.preventDefault();
                  setShowCreateSheet(true);
                  return;
                }
              };

                return (
                    <Link
                      key={item.href || 'create'}
                      href={(item as any).action === 'create' ? '#' : item.href!}
                      onClick={handleClick}
                      className={`flex items-center justify-center transition-all relative w-12 h-12 rounded-2xl group ${
                        isActive
                          ? 'text-foreground'
                          : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                      }`}
                      >
                      <div className={`w-10 h-10 flex items-center justify-center rounded-xl transition-colors ${
                        isActive
                          ? 'bg-black/5 dark:bg-white/10'
                          : 'group-hover:bg-black/5 dark:group-hover:bg-white/5'
                      }`}>
                        {(item as any).isProfile && userAvatarUrl && !avatarFailed ? (
                          <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full">
                            <img
                              src={userAvatarUrl}
                              alt="User profile"
                              className="h-full w-full object-cover"
                              onError={() => setAvatarFailed(true)}
                            />
                          </span>
                        ) : (
                          <Icon
                            size={24}
                            strokeWidth={isActive ? 2.5 : 2}
                            fill={isActive ? 'currentColor' : 'none'}
                          />
                        )}
                      </div>

                      {item.href === '/alerts' && unreadCount > 0 && (
  <span className="absolute top-1.5 right-1.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[14px] h-3.5 px-1 flex items-center justify-center border-2 border-white dark:border-black">
  {unreadCount > 9 ? '9+' : unreadCount}
  </span>
  )}
</Link>
);
})}
              </div>
            </nav>
          </>
        );
}
