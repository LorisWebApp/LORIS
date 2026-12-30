-- Landing-page "Popular" carousel: ranks catalogue materials by REAL activity
-- (distinct users who favourited them + distinct users who have reading progress on them).
-- Safe to re-run. Does not touch existing tables or policies.
--
-- Deployment note: this repository contains no definition of the public.public_materials view that the
-- landing page already reads. The function body is plpgsql so this migration succeeds even if the view is
-- created later; the function only works once the view exists.
--
-- Privacy: only aggregate counts of distinct users are returned (no user ids), and only for materials that
-- are already exposed through public.public_materials. EXECUTE is granted to anon + authenticated because the
-- landing page is public; remove the anon grant if the landing page should not show popularity.

create or replace function public.popular_public_materials(p_limit integer default 12)
returns table (
  id uuid,
  title text,
  author text,
  image_url text,
  file_type text,
  category_name text,
  popularity bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return query
  select
    pm.id::uuid,
    pm.title::text,
    pm.author::text,
    pm.image_url::text,
    pm.file_type::text,
    pm.category_name::text,
    (coalesce(f.c, 0) + coalesce(r.c, 0))::bigint as popularity
  from public.public_materials pm
  left join (
    select material_id, count(distinct user_id) as c from public.user_favourites group by material_id
  ) f on f.material_id = pm.id
  left join (
    select material_id, count(distinct user_id) as c from public.reading_progress group by material_id
  ) r on r.material_id = pm.id
  where coalesce(f.c, 0) + coalesce(r.c, 0) > 0
  order by popularity desc, pm.title
  limit least(greatest(coalesce(p_limit, 12), 1), 24);
end;
$$;

revoke all on function public.popular_public_materials(integer) from public;
grant execute on function public.popular_public_materials(integer) to anon, authenticated;
