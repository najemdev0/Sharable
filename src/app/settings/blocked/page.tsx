'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { useNavBack } from '@/components/NavigationHistoryProvider';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SettingsCard, secondaryButtonClass } from '@/components/settings/ui';

interface BlockedUser {
  id: string;
  blockedAt: string;
  profile: {
    id: string;
    fullName: string;
    username: string;
    avatarUrl: string;
  };
}

function resolveAvatarUrl(avatarUrl: string) {
  if (!avatarUrl) return '';
  if (avatarUrl.startsWith('http') || avatarUrl.startsWith('/')) return avatarUrl;
  return `/api/media/avatars/${avatarUrl}`;
}

export default function BlockedUsersPage() {
  const { goBack } = useNavBack();
  const [users, setUsers] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedUser, setSelectedUser] = useState<BlockedUser | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [unblocking, setUnblocking] = useState(false);

  const loadBlockedUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/settings/blocked', { credentials: 'include', cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not load blocked users');
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (err: any) {
      setError(err?.message || 'Could not load blocked users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBlockedUsers();
  }, [loadBlockedUsers]);

  const handleUnblock = async () => {
    if (!selectedUser || unblocking) return;
    setUnblocking(true);
    try {
      const response = await fetch(`/api/users/${encodeURIComponent(selectedUser.id)}/block`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not unblock user');
      setUsers((current) => current.filter((user) => user.id !== selectedUser.id));
      toast.success(`Unblocked @${selectedUser.profile.username}`);
      setDialogOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Could not unblock user. Please try again.');
    } finally {
      setUnblocking(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur md:top-20">
        <div className="mx-auto flex h-16 max-w-2xl items-center gap-3 px-4 md:px-8">
          <button
            type="button"
            onClick={() => goBack()}
            aria-label="Go back"
            className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <h1 className="text-lg font-bold tracking-tight">Blocked users</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6 md:px-8 md:pt-8">
        {loading ? (
          <div className="space-y-2" aria-label="Loading blocked users" role="status">
            {[0, 1, 2].map((item) => (
              <Skeleton key={item} className="h-[72px] w-full rounded-2xl" />
            ))}
          </div>
        ) : error ? (
          <SettingsCard className="px-4 py-8 text-center">
            <p role="alert" className="text-sm text-muted-foreground">
              {error}
            </p>
            <button type="button" onClick={loadBlockedUsers} className={`${secondaryButtonClass} mt-4`}>
              Try again
            </button>
          </SettingsCard>
        ) : users.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <span className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserX size={26} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold">No blocked users</h2>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
              People you block will appear here. Blocking hides their posts and stops them from interacting with you.
            </p>
          </div>
        ) : (
          <SettingsCard className="divide-y divide-border">
            {users.map((user) => {
              const avatarSrc = resolveAvatarUrl(user.profile.avatarUrl);
              const initials = (user.profile.fullName || user.profile.username || '?').trim().charAt(0).toUpperCase();
              return (
                <div key={user.id} className="flex items-center gap-3 px-4 py-3.5">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt=""
                      className="size-11 shrink-0 rounded-full bg-muted object-cover"
                    />
                  ) : (
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground">
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{user.profile.fullName || user.profile.username}</p>
                    <p className="truncate text-xs text-muted-foreground">@{user.profile.username}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUser(user);
                      setDialogOpen(true);
                    }}
                    className="h-9 shrink-0 rounded-full border border-border px-4 text-xs font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Unblock
                  </button>
                </div>
              );
            })}
          </SettingsCard>
        )}
      </main>

      <AlertDialog open={dialogOpen} onOpenChange={(open) => {
        setDialogOpen(open);
        if (!open && !unblocking) setSelectedUser(null);
      }}>
        <AlertDialogContent className="rounded-2xl border border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Unblock @{selectedUser?.profile.username}?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              {selectedUser?.profile.fullName || 'This user'} will be able to see your posts and interact with you again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={unblocking}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleUnblock();
              }}
              disabled={unblocking}
              className="rounded-xl bg-primary text-primary-foreground hover:opacity-90"
            >
              {unblocking ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              {unblocking ? 'Unblocking…' : 'Unblock'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
