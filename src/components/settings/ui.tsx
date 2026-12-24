import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-32 space-y-3 md:scroll-mt-40">
      <div className="space-y-1 px-1">
        <h2
          id={`${id}-heading`}
          className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground"
        >
          {title}
        </h2>
        {description ? <p className="text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function SettingsCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('overflow-hidden rounded-2xl border border-border bg-card', className)}>
      {children}
    </div>
  );
}

export function SettingsRow({
  icon: Icon,
  title,
  description,
  control,
  tone = 'default',
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  control?: React.ReactNode;
  tone?: 'default' | 'destructive';
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-4">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-xl',
          tone === 'destructive' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'
        )}
      >
        <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', tone === 'destructive' && 'text-destructive')}>{title}</p>
        {description ? (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {control ? <div className="shrink-0">{control}</div> : null}
    </div>
  );
}

export function SettingsLinkRow({
  icon: Icon,
  title,
  description,
  href,
  tone = 'default',
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  href: string;
  tone?: 'default' | 'destructive';
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 px-4 py-4 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-xl',
          tone === 'destructive' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'
        )}
      >
        <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', tone === 'destructive' && 'text-destructive')}>{title}</p>
        {description ? (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <ChevronRight
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
        className={cn(
          'shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5',
          tone === 'destructive' && 'text-destructive/70'
        )}
      />
    </Link>
  );
}

export const inputClass =
  'h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60';

export const primaryButtonClass =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50';

export const secondaryButtonClass =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50';

export const destructiveButtonClass =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-destructive px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50';
