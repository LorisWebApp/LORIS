-- Organisation administrators may remove end users from their organisation.
-- They cannot remove administrator memberships, and no signed-in user may
-- delete their own organisation membership through this RLS policy.

create or replace function public.loris_is_own_profile(target_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public."Profiles" p
    where p.id = target_profile_id
      and p.auth_user_id = (select auth.uid())
  );
$$;

revoke all on function public.loris_is_own_profile(uuid) from public;
grant execute on function public.loris_is_own_profile(uuid) to authenticated;

drop policy if exists memberships_admin_delete on public."Memberships";
create policy memberships_admin_delete on public."Memberships"
for delete to authenticated
using (
  not public.loris_is_own_profile(user_id)
  and (
    public.loris_is_platform_manager()
    or (role = 'end_user' and public.loris_is_org_admin(organisation_id))
  )
);
