ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS post_display_mode text NOT NULL DEFAULT 'full_name';

UPDATE public.profiles
SET post_display_mode = 'full_name'
WHERE post_display_mode IS NULL OR post_display_mode NOT IN ('full_name', 'username', 'both');

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_post_display_mode_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_post_display_mode_check
  CHECK (post_display_mode IN ('full_name', 'username', 'both'));
