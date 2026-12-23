'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Drawer, DrawerContent } from '@/components/ui/drawer';
import { Loader } from '@/components/ui/loader';
import { UserCircle, X } from 'lucide-react';

interface FollowUser {
  id: string;
  full_name: string | null;
  username: string;
  avatar_url: string | null;
}

interface FollowListSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | null;
  type: 'followers' | 'following';
}

export function FollowListSheet({ open, onOpenChange, userId, type }: FollowListSheetProps) {
  const [users, setUsers] = useState<FollowUser[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setLoading(true);

    fetch(`/api/follow?user_id=${encodeURIComponent(userId)}&type=${type}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const rows = Array.isArray(data?.data) ? data.data : [];
        const mapped: FollowUser[] = rows
          .map((row: any) => {
            const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
            return profile ? {
              id: profile.id,
              full_name: profile.full_name,
              username: profile.username,
              avatar_url: profile.avatar_url,
            } : null;
          })
          .filter(Boolean);
        setUsers(mapped);
      })
      .catch(() => {
        if (active) setUsers([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, userId, type]);

  const title = type === 'followers' ? 'Followers' : 'Following';

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="bg-background border-black/10 dark:border-white/10 p-0 max-h-[80vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-black/5 dark:border-white/5">
          <h2 className="text-base font-bold">{title}</h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={`Close ${title.toLowerCase()}`}
            className="p-2 rounded-full text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X size={20} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <Loader centered={true} />
            </div>
          ) : users.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <div className="w-12 h-12 rounded-full bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center mb-3">
                <UserCircle size={24} className="text-zinc-400" strokeWidth={1.5} />
              </div>
              <p className="text-sm font-semibold text-zinc-500">
                {type === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
              </p>
            </div>
          ) : (
            users.map((user) => (
              <Link
                key={user.id}
                href={`/${user.username}`}
                onClick={() => onOpenChange(false)}
                className="flex items-center gap-3 px-4 py-3 border-b border-black/5 dark:border-white/5 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
              >
                <div className="w-11 h-11 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-900 shrink-0">
                  <img
                    src={user.avatar_url
                      ? `/api/media/avatars/${user.avatar_url}`
                      : `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.full_name || user.username || 'User')}`}
                    alt={user.full_name || user.username}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm truncate">{user.full_name || user.username}</p>
                  <p className="text-xs text-zinc-500 truncate">@{user.username}</p>
                </div>
              </Link>
            ))
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
