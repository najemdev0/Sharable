alter table public.profiles
  add column if not exists notify_likes boolean not null default true,
  add column if not exists notify_comments boolean not null default true,
  add column if not exists notify_reposts boolean not null default true,
  add column if not exists notify_followers boolean not null default true;
