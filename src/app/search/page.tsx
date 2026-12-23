'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search as SearchIcon, X, CircleUser, ChevronRight } from 'lucide-react';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { BottomNav } from '@/components/BottomNav';

interface UserResult {
  id: string;
  full_name: string | null;
  username: string;
  avatar_url: string | null;
  bio?: string | null;
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const [query, setQuery] = useState(initialQuery);
  const [users, setUsers] = useState<UserResult[]>([]);
  const [loading, setLoading] = useState(true);

  const loadUsers = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const url = q.trim().length >= 2
        ? `/api/search?q=${encodeURIComponent(q.trim())}&type=users`
        : '/api/search?random=true&type=users';
      const res = await fetch(url);
      const data = await res.json();
      setUsers(data.users || []);
    } catch (error) {
      console.error('Search error:', error);
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, loadUsers]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="fixed top-0 left-0 right-0 z-50 bg-background md:hidden">
        <div className="h-16 px-4 flex items-center gap-3">
          <div className="flex-1 relative flex items-center bg-zinc-100 dark:bg-zinc-900 rounded-full px-3 h-12">
            <SearchIcon size={24} strokeWidth={1.5} className="text-zinc-400 shrink-0" />
            <label htmlFor="search-users" className="sr-only">Search users</label>
            <input
              id="search-users"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search users"
              className="flex-1 bg-transparent px-2 focus:outline-none text-base h-full"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="p-1 text-zinc-400 hover:text-black dark:hover:text-white transition-colors"
              >
                <X size={20} strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="pt-20 px-4 pb-24 w-full">
        <div className="mb-4 flex items-center gap-2 px-1 text-sm font-bold uppercase tracking-wider text-zinc-500 md:pt-2">
          <CircleUser size={14} strokeWidth={2} /> Users
        </div>

        {loading ? (
          <div className="space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-3 animate-pulse rounded-2xl border border-zinc-200 dark:border-zinc-800">
                <div className="w-12 h-12 rounded-full bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-32 bg-muted rounded" />
                  <div className="h-3 w-20 bg-muted rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : users.length > 0 ? (
          <div className="space-y-2">
            {users.map((user) => (
              <button
                key={user.id}
                onClick={() => router.push(`/${user.username}`)}
                className="w-full flex items-center gap-4 p-3 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors text-left"
              >
                <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0">
                  <img
                    src={user.avatar_url ? `/api/media/avatars/${user.avatar_url}` : `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.full_name || user.username || 'User')}`}
                    alt={user.full_name || user.username}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold truncate">{user.full_name || user.username}</span>
                    <VerifiedBadge username={user.username} />
                  </div>
                  <p className="text-sm text-zinc-500 truncate">@{user.username}</p>
                </div>
                <ChevronRight size={20} className="text-zinc-400 shrink-0" />
              </button>
            ))}
          </div>
        ) : (
          <div className="py-20 text-center text-zinc-500">No users found</div>
        )}
      </main>

      <BottomNav />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchContent />
    </Suspense>
  );
}
