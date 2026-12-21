-- Lets each user choose how the author name appears on post cards:
-- 'full_name' (default), 'username', or 'both' ("Full name (@username)")
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS post_display_mode TEXT NOT NULL DEFAULT 'full_name';

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_post_display_mode_check;
ALTER TABLE profiles
  ADD CONSTRAINT profiles_post_display_mode_check
  CHECK (post_display_mode IN ('full_name', 'username', 'both'));
