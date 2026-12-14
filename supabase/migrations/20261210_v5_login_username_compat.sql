-- YUKK POS login compatibility migration
-- Adds the username column used by username-login and Staff Management.
-- Existing Owner accounts may keep username NULL because they sign in by email.

alter table public.profiles
  add column if not exists username text;

-- Usernames are case-insensitive and unique when supplied.
create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null and btrim(username) <> '';

