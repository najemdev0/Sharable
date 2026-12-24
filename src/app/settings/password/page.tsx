'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useNavBack } from '@/components/NavigationHistoryProvider';
import {
  SettingsCard,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/settings/ui';

function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  hint?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className={`${inputClass} pr-11`}
          required
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {visible ? <EyeOff size={17} strokeWidth={1.75} aria-hidden="true" /> : <Eye size={17} strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </div>
      {hint ? <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export default function ChangePasswordPage() {
  const { goBack } = useNavBack();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/settings/password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not update your password.');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(true);
    } catch (err: any) {
      setError(err?.message || 'Could not update your password. Please try again.');
    } finally {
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
          <h1 className="text-lg font-bold tracking-tight">Change password</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 pb-24 pt-6 md:px-8 md:pt-8">
        {success ? (
          <SettingsCard>
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <span className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted text-foreground">
                <CheckCircle2 size={28} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h2 className="text-lg font-semibold">Password updated</h2>
              <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
                Use your new password the next time you sign in to Sharable.
              </p>
              <Link href="/settings" className={`${primaryButtonClass} mt-6`}>
                Back to settings
              </Link>
            </div>
          </SettingsCard>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <SettingsCard className="space-y-4 p-4">
              <PasswordField
                id="current-password"
                label="Current password"
                value={currentPassword}
                onChange={setCurrentPassword}
                placeholder="Enter your current password"
                autoComplete="current-password"
              />
              <PasswordField
                id="new-password"
                label="New password"
                value={newPassword}
                onChange={setNewPassword}
                placeholder="Enter a new password"
                autoComplete="new-password"
                hint="At least 6 characters."
              />
              <PasswordField
                id="confirm-password"
                label="Confirm new password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Re-enter your new password"
                autoComplete="new-password"
              />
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
              <button
                type="submit"
                disabled={loading || !currentPassword || !newPassword || !confirmPassword}
                className={primaryButtonClass}
              >
                {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
                {loading ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
