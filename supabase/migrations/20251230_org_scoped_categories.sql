-- ============================================================
-- Org-scoped categories
--   organisation_id IS NULL  => system/default category
--     (visible & selectable by all orgs; not editable/deletable by orgs)
--   organisation_id = <org>  => owned by that org
--     (visible/editable/deletable ONLY by that org)
-- ============================================================

-- 1. Add the column (existing rows become shared defaults via NULL)
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS organisation_id bigint
  REFERENCES public."Organisation"(id)
  ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS categories_organisation_id_idx
  ON public.categories (organisation_id);

-- 2. Drop the old permissive policies
DROP POLICY IF EXISTS "Public can view categories"        ON public.categories;
DROP POLICY IF EXISTS "categories_authenticated_read"     ON public.categories;
DROP POLICY IF EXISTS "categories_admin_manage"           ON public.categories;
DROP POLICY IF EXISTS "Anyone can view categories"        ON public.categories;
DROP POLICY IF EXISTS "Admins can manage categories"      ON public.categories;

-- 3. Enable RLS
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- Helper: organisations the current auth user is an active member of.
CREATE OR REPLACE FUNCTION public.current_user_org_ids()
RETURNS SETOF bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.organisation_id
  FROM public."Memberships" m
  JOIN public."Profiles" p ON p.id = m.user_id
  WHERE p.auth_user_id = auth.uid()
    AND m.status = 'active';
$$;

-- 4. Org-scoped policies
DROP POLICY IF EXISTS "categories_select_scoped"         ON public.categories;
DROP POLICY IF EXISTS "categories_select_defaults_anon"  ON public.categories;
DROP POLICY IF EXISTS "categories_insert_own_org"        ON public.categories;
DROP POLICY IF EXISTS "categories_update_own_org"        ON public.categories;
DROP POLICY IF EXISTS "categories_delete_own_org"        ON public.categories;

CREATE POLICY "categories_select_scoped"
  ON public.categories
  FOR SELECT
  TO authenticated
  USING (
    organisation_id IS NULL
    OR organisation_id IN (SELECT public.current_user_org_ids())
  );

CREATE POLICY "categories_select_defaults_anon"
  ON public.categories
  FOR SELECT
  TO anon
  USING (organisation_id IS NULL);

CREATE POLICY "categories_insert_own_org"
  ON public.categories
  FOR INSERT
  TO authenticated
  WITH CHECK (
    organisation_id IS NOT NULL
    AND organisation_id IN (SELECT public.current_user_org_ids())
  );

CREATE POLICY "categories_update_own_org"
  ON public.categories
  FOR UPDATE
  TO authenticated
  USING (
    organisation_id IS NOT NULL
    AND organisation_id IN (SELECT public.current_user_org_ids())
  )
  WITH CHECK (
    organisation_id IS NOT NULL
    AND organisation_id IN (SELECT public.current_user_org_ids())
  );

CREATE POLICY "categories_delete_own_org"
  ON public.categories
  FOR DELETE
  TO authenticated
  USING (
    organisation_id IS NOT NULL
    AND organisation_id IN (SELECT public.current_user_org_ids())
  );