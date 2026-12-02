-- 084_profile_projects_integrity.sql
--
-- Closes three integrity gaps found on review of migration 083 (2026-12-02).
--
-- 083 was already merged into main and is REFERENCE-COMPLETE but not applied
-- anywhere. Rather than silently editing an applied migration — which would break
-- migration history for anyone who had run it — this corrective migration carries
-- the fixes and is safe whether or not 083 has been applied.
--
-- ---------------------------------------------------------------------------
-- GAP 1: A PROJECT COULD LINK TO ANOTHER PROFILE'S EMPLOYMENT RECORD
-- ---------------------------------------------------------------------------
-- 083 declared:
--     work_experience_id uuid REFERENCES public.profile_work_experience(id) ON DELETE SET NULL
-- That verifies the employment row EXISTS. It does not verify the row belongs to
-- the SAME profile as the project. A single-column foreign key cannot express
-- that; SQL needs a composite key.
--
-- PROVEN, not assumed: scripts/db/verify-083-gaps.mjs inserted a project on
-- profile A pointing at profile B's job and the row was ACCEPTED.
--
-- The fix is a composite foreign key:
--     (work_experience_id, profile_id) -> (id, profile_id)
-- which requires a UNIQUE constraint on the parent pair. profile_work_experience
-- has a single-column PK on id, so a UNIQUE (id, profile_id) is added. That is
-- satisfied by existing data automatically: id is already unique, so any pair
-- containing it is unique. No row is rewritten.
--
-- ON DELETE SET NULL still applies, but now it must null BOTH columns — which is
-- impossible, because profile_id is NOT NULL. So the delete behaviour moves to a
-- trigger that nulls only work_experience_id, preserving the 083 requirement
-- that deleting a job keeps the project.
--
-- ---------------------------------------------------------------------------
-- GAP 2: NO INDEX ON work_experience_id
-- ---------------------------------------------------------------------------
-- Postgres does NOT automatically index a referencing foreign key. Without one,
-- every DELETE or UPDATE on profile_work_experience scans profile_projects in
-- full, and the ON DELETE SET NULL trigger does too.
--
-- ---------------------------------------------------------------------------
-- GAP 3: REVOKE WAS INCOMPLETE FOR service_role
-- ---------------------------------------------------------------------------
-- 083 revoked from anon and partially from authenticated, which matches migration
-- 040 for the other child tables. service_role legitimately needs full access for
-- server-side saves, so it is granted explicitly rather than left implicit.
--
-- ADDITIVE AND IDEMPOTENT. Safe to run whether or not 083 has been applied, and
-- safe to re-run.

-- ---------------------------------------------------------------------------
-- Preconditions: if 083 was never applied, this migration is a no-op.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.profile_projects') IS NULL THEN
    RAISE NOTICE '084: profile_projects does not exist — apply 083 first. Skipping.';
    RETURN;
  END IF;

  -- -------------------------------------------------------------------------
  -- GAP 1a: unique parent pair so a composite FK is expressible
  -- -------------------------------------------------------------------------
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profile_work_experience_id_profile_unique'
      AND conrelid = 'public.profile_work_experience'::regclass
  ) THEN
    ALTER TABLE public.profile_work_experience
      ADD CONSTRAINT profile_work_experience_id_profile_unique UNIQUE (id, profile_id);
  END IF;

  -- -------------------------------------------------------------------------
  -- GAP 1b: drop the single-column FK, which cannot enforce same-profile
  -- -------------------------------------------------------------------------
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profile_projects_work_experience_id_fkey'
      AND conrelid = 'public.profile_projects'::regclass
  ) THEN
    ALTER TABLE public.profile_projects
      DROP CONSTRAINT profile_projects_work_experience_id_fkey;
  END IF;

  -- -------------------------------------------------------------------------
  -- GAP 1c: composite FK — the employment record must belong to the SAME profile
  -- -------------------------------------------------------------------------
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profile_projects_employment_same_profile'
      AND conrelid = 'public.profile_projects'::regclass
  ) THEN
    ALTER TABLE public.profile_projects
      ADD CONSTRAINT profile_projects_employment_same_profile
      FOREIGN KEY (work_experience_id, profile_id)
      REFERENCES public.profile_work_experience (id, profile_id);
  END IF;

  -- -------------------------------------------------------------------------
  -- GAP 2: index the referencing column
  -- -------------------------------------------------------------------------
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'profile_projects_work_experience'
  ) THEN
    CREATE INDEX profile_projects_work_experience
      ON public.profile_projects (work_experience_id)
      WHERE work_experience_id IS NOT NULL;
  END IF;

  RAISE NOTICE '084: profile_projects integrity constraints applied.';
END $$;

-- ---------------------------------------------------------------------------
-- Deleting an employment record must KEEP the project and clear only the link.
--
-- Replaces the simple ON DELETE SET NULL from 083, which the composite FK cannot
-- provide (it would have to null profile_id, which is NOT NULL). A BEFORE DELETE
-- trigger on the parent achieves the same guarantee while the composite FK
-- continues to prevent cross-profile associations.
--
-- GUARDED. My first version created this function and trigger unconditionally, so
-- running 084 without 083 would have failed on a missing table. The whole
-- installation is now inside one existence check: without profile_projects there
-- is nothing to protect, so creating a trigger to protect it would be wrong as
-- well as broken.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.profile_projects') IS NULL THEN
    RAISE NOTICE '084: profile_projects absent — skipping the employment-link trigger.';
    RETURN;
  END IF;

  EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.clear_project_employment_link()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $body$
    BEGIN
      UPDATE public.profile_projects
         SET work_experience_id = NULL
       WHERE work_experience_id = OLD.id;
      RETURN OLD;
    END;
    $body$;
  $fn$;

  EXECUTE $c$
    COMMENT ON FUNCTION public.clear_project_employment_link() IS
      'Clears the employment link when a job is deleted, keeping the project. Replaces the ON DELETE SET NULL that a composite FK cannot express.';
  $c$;

  EXECUTE 'DROP TRIGGER IF EXISTS profile_work_experience_clear_project_link ON public.profile_work_experience';

  EXECUTE $t$
    CREATE TRIGGER profile_work_experience_clear_project_link
      BEFORE DELETE ON public.profile_work_experience
      FOR EACH ROW EXECUTE FUNCTION public.clear_project_employment_link();
  $t$;

  RAISE NOTICE '084: employment-link trigger installed.';
END $$;

-- ---------------------------------------------------------------------------
-- GAP 3: service_role needs full access for server-side saves.
-- anon and the truncate/trigger/references restrictions from 083/040 are left
-- exactly as they are.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.profile_projects') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.profile_projects TO service_role;
  ELSE
    RAISE NOTICE '084: profile_projects absent — no grants to apply.';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
