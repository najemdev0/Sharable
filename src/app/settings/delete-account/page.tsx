'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Eye, EyeOff, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useNavBack } from '@/components/NavigationHistoryProvider';
import { supabase } from '@/lib/supabase';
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
import {
  SettingsCard,
  destructiveButtonClass,
  inputClass,
  secondaryButtonClass,
} from '@/components/settings/ui';

export default function DeleteAccountPage() {
  const router = useRouter();
  const { goBack } = useNavBack();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);

  const canSubmit = password.length > 0 && confirmation.trim() === 'DELETE' && !loading;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!password) {
      setError('Enter your password to continue.');
      return;
    }
    if (confirmation.trim() !== 'DELETE') {
      setError('Type DELETE to confirm.');
      return;
    }
    setShowConfirmDialog(true);
  };

  const handleDeleteAccount = async () => {
    if (loading) return;
    setLoading(true);
    setError('');
    setShowConfirmDialog(false);
    try {
      const response = await fetch('/api/settings/delete-account', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, confirmation: confirmation.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not delete your account.');
      }

      try {
        await supabase.auth.signOut();
      } catch {
        // The server already cleared the auth cookie.
      }
      toast.success('Your account has been deleted');
      router.replace('/');
      router.refresh();
    } catch (err: any) {
      setError(err?.message || 'Could not delete your account. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur md:top-20">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-3 px-4 md:px-8">
          <button
            type="button"
            onClick={() => goBack()}
            aria-label="Go back"
            className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <h1 className="text-lg font-bold tracking-tight">Delete account</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 pb-24 pt-6 md:px-8 md:pt-8">
        <div className="mb-6 flex gap-3 rounded-2xl border border-destructive/25 bg-destructive/10 p-4">
          <AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-destructive" />
          <div className="space-y-2">
            <p className="text-sm font-semibold text-destructive">This action is permanent</p>
            <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-foreground/80">
              <li>Your profile, posts, comments, likes, and reposts will be deleted.</li>
              <li>Your followers, messages, notifications, and uploads will be removed.</li>
              <li>You will not be able to recover your account or username.</li>
            </ul>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <SettingsCard className="space-y-4 p-4">
            <div className="space-y-1.5">
              <label htmlFor="delete-password" className="block text-xs font-medium text-muted-foreground">
                Confirm with your password
              </label>
              <div className="relative">
                <input
                  id="delete-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className={`${inputClass} pr-11`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff size={17} strokeWidth={1.75} aria-hidden="true" /> : <Eye size={17} strokeWidth={1.75} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="delete-confirmation" className="block text-xs font-medium text-muted-foreground">
                Type DELETE to confirm
              </label>
              <input
                id="delete-confirmation"
                type="text"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="DELETE"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className={inputClass}
              />
            </div>
          </SettingsCard>

          {error ? (
            <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link href="/settings" className={secondaryButtonClass}>
              Cancel
            </Link>
            <button type="submit" disabled={!canSubmit} className={destructiveButtonClass}>
              {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
              {loading ? 'Deleting…' : 'Delete account'}
            </button>
          </div>
        </form>
      </main>

      <AlertDialog open={showConfirmDialog} onOpenChange={(open) => {
        if (!loading) setShowConfirmDialog(open);
      }}>
        <AlertDialogContent className="rounded-2xl border border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive">Delete your account permanently?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              This cannot be undone. All of your posts, comments, messages, and media will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={loading}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleDeleteAccount();
              }}
              disabled={loading}
              className="rounded-xl bg-destructive text-white hover:opacity-90"
            >
              {loading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              {loading ? 'Deleting…' : 'Delete permanently'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
