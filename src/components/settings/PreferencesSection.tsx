'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check, Monitor, Moon, Palette, SlidersHorizontal, Sun, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { usePostDisplay } from '@/components/PostDisplayProvider';
import type { PostDisplayMode } from '@/lib/post-display';
import { SettingsCard, SettingsSection } from './ui';

const THEME_OPTIONS: Array<{ value: 'light' | 'dark' | 'system'; label: string; icon: LucideIcon }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

const POST_DISPLAY_OPTIONS: Array<{ value: PostDisplayMode; label: string; example: string }> = [
  { value: 'full_name', label: 'Full name', example: 'Rahim Uddin' },
  { value: 'username', label: 'Username', example: '@rahim' },
  { value: 'both', label: 'Both', example: 'Rahim Uddin (@rahim)' },
];

export function PreferencesSection() {
  const { theme, setTheme } = useTheme();
  const { mode: postDisplayMode, setMode: setPostDisplayMode, saving: savingPostDisplay } = usePostDisplay();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const activeTheme = mounted ? theme ?? 'system' : null;

  const handlePostDisplayChange = async (mode: PostDisplayMode) => {
    if (mode === postDisplayMode || savingPostDisplay) return;
    const saved = await setPostDisplayMode(mode);
    if (saved) toast.success('Feed preference saved');
    else toast.error('Could not save your preference. Please try again.');
  };

  return (
    <SettingsSection
      id="preferences"
      title="Preferences"
      description="Personalize how Sharable looks and how your posts appear."
    >
      <SettingsCard>
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <Palette size={18} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Theme</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Choose how Sharable looks on this device.
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Theme"
            className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1"
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
              event.preventDefault();
              const currentIndex = THEME_OPTIONS.findIndex((option) => option.value === activeTheme);
              const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
              const nextIndex = (currentIndex + delta + THEME_OPTIONS.length) % THEME_OPTIONS.length;
              const next = THEME_OPTIONS[nextIndex];
              setTheme(next.value);
              document.getElementById(`theme-option-${next.value}`)?.focus();
            }}
          >
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = activeTheme === option.value;
              return (
                <button
                  key={option.value}
                  id={`theme-option-${option.value}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active || (activeTheme === null && option.value === 'system') ? 0 : -1}
                  onClick={() => setTheme(option.value)}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? 'bg-background font-semibold text-foreground shadow-sm ring-1 ring-border'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-border p-4">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <SlidersHorizontal size={18} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Post card display</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Feed preference: choose how your name shows on your posts.
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Post card name display"
            className="mt-3 flex flex-col gap-2"
            onKeyDown={(event) => {
              if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) return;
              event.preventDefault();
              const currentIndex = POST_DISPLAY_OPTIONS.findIndex((option) => option.value === postDisplayMode);
              const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
              const nextIndex = (currentIndex + delta + POST_DISPLAY_OPTIONS.length) % POST_DISPLAY_OPTIONS.length;
              handlePostDisplayChange(POST_DISPLAY_OPTIONS[nextIndex].value);
              const radios = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
              radios[nextIndex]?.focus();
            }}
          >
            {POST_DISPLAY_OPTIONS.map((option) => {
              const active = postDisplayMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  disabled={savingPostDisplay}
                  onClick={() => handlePostDisplayChange(option.value)}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
                    active
                      ? 'border-foreground bg-background'
                      : 'border-transparent bg-muted/50 hover:bg-muted'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{option.example}</span>
                  </span>
                  {active ? <Check size={17} strokeWidth={2} aria-hidden="true" className="shrink-0" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}
