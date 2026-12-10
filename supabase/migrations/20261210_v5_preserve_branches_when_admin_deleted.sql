-- YUKK POS: preserve Admin-owned branches and all branch data when deleting an Admin.
-- Detach the deleted Admin from the branch instead of cascading branch deletion.
alter table public.branches
  drop constraint if exists branches_owner_admin_id_fkey;

alter table public.branches
  add constraint branches_owner_admin_id_fkey
  foreign key (owner_admin_id)
  references public.profiles(id)
  on delete set null;
