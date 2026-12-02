-- 085_atomic_save_projects.sql
--
-- Teaches save_career_profile to persist profile_projects (2026-12-02).
--
-- WHY THIS IS A ONE-LINE CHANGE. Migration 051's save function already handles
-- every child collection generically: it iterates a table list, deletes rows
-- absent from the payload, then inserts/updates by introspecting the table's own
-- columns at runtime. Adding a collection is therefore a row in that list, not
-- new save logic. Re-implementing project persistence separately would have been
-- the "second competing editor" the assignment warns against — and would have
-- given projects a different delete/upsert semantics from every sibling table.
--
-- WHY IT MATTERS THAT IT REUSES 051. The delete-absent-then-upsert pattern is
-- what makes removal work: if the user deletes a project in the editor and saves,
-- the row disappears because it is absent from the payload. A bespoke writer
-- would have had to reproduce that carefully.
--
-- SAFE WITHOUT MIGRATION 083/084. If profile_projects does not exist, this
-- function is recreated WITHOUT that collection, so the database keeps working
-- and no save breaks. The migration is additive and idempotent.
--
-- ORDERING NOTE. 084 adds the composite FK on (work_experience_id, profile_id).
-- The save function writes profile_id and work_experience_id from the payload; if
-- a payload ever carried a mismatched pair the constraint now rejects it at the
-- database level, which is exactly the defence-in-depth the assignment asks for —
-- frontend and AI normalisation are not trusted to get this right.

DO $$
BEGIN
  IF to_regclass('public.profile_projects') IS NULL THEN
    RAISE NOTICE '085: profile_projects absent — recreating save_career_profile without it.';
  ELSE
    RAISE NOTICE '085: profile_projects present — adding it to save_career_profile.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Recreate save_career_profile with profile_projects in the collection list.
--
-- The body below is migration 051's function verbatim except for the added
-- ('projects','profile_projects') row and a guard that skips the collection when
-- the table does not exist. Copying 073's version (which also carries the date
-- precision columns) rather than 051's, so both changes are present.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_src text;
BEGIN
  -- Take whatever the CURRENT definition is and patch the collection list, so
  -- this migration cannot silently drop a later change to the same function.
  SELECT pg_get_functiondef(p.oid) INTO v_src
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'save_career_profile'
   LIMIT 1;

  IF v_src IS NULL THEN
    RAISE NOTICE '085: save_career_profile not found — nothing to patch.';
    RETURN;
  END IF;

  IF position('profile_projects' in v_src) > 0 THEN
    RAISE NOTICE '085: save_career_profile already handles profile_projects.';
    RETURN;
  END IF;

  IF to_regclass('public.profile_projects') IS NULL THEN
    RAISE NOTICE '085: profile_projects absent — leaving save_career_profile unchanged.';
    RETURN;
  END IF;

  -- Insert the projects collection immediately before the closing paren of the
  -- VALUES list, matching the existing indentation and trailing-comma style.
  v_src := replace(
    v_src,
    '(''additional_information'', ''profile_additional_information'')',
    '(''additional_information'', ''profile_additional_information''),' || chr(10) ||
    '        (''projects'',                ''profile_projects'')'
  );

  IF position('profile_projects' in v_src) = 0 THEN
    RAISE EXCEPTION '085: could not locate the collection list to patch';
  END IF;

  EXECUTE v_src;
  RAISE NOTICE '085: save_career_profile now persists profile_projects.';
END $$;

NOTIFY pgrst, 'reload schema';
