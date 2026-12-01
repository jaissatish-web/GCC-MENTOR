-- 083_profile_projects.sql
--
-- Structured project experience (2026-12-01).
--
-- WHY. A Gulf CV is often a list of PROJECTS, not just employers: an engineer
-- moves between shutdowns, packages and sites, and the project is the unit a
-- recruiter recognises. Until now every project was flattened into one
-- profile_additional_information.value string, so "Offshore gas processing
-- package, ADNOC, 2019-2021, I commissioned the DCS" lost its structure: which
-- part was the project's scope, which was the candidate's own work, and who was
-- the client rather than the employer.
--
-- WHY A SEPARATE TABLE RATHER THAN category_name ON additional_information.
-- additional_information already carries structured custom sections (069) and
-- stays the right home for text-only entries. A project is not text: it has a
-- client, a contractor, a location, dates with their own precision, and a set of
-- technologies. Modelling it as another key/value row would mean parsing free
-- text back out of `value` forever. One table is the smaller change.
--
-- WHAT THIS TABLE MUST NEVER DO (master assignment §10, twice):
--   1. "Do not incorrectly treat the project client as the candidate's employer."
--      => `client` is its own column, NEVER copied into career_profiles or
--         profile_work_experience. `work_experience_id` is the ONLY link to an
--         employer and it is nullable.
--   2. "Do not assume the project's complete scope represents the candidate's
--      personal responsibilities."
--      => `scope` and `responsibilities` are separate columns. `scope` is the
--         project's; `responsibilities` is the candidate's own part.
--
-- NULLABLE work_experience_id IS THE POINT. The assignment says to "associate
-- projects with employment records only when supported by the source or
-- confirmed by the user" and to "avoid forcing unsupported relationships merely
-- to satisfy the database schema". NULL means "the source did not establish
-- this", never "attach it to the nearest job". ON DELETE SET NULL, not CASCADE:
-- deleting an employment record must not silently destroy project history the
-- candidate still needs.
--
-- DATE PRECISION follows migration 073 exactly: the same 'year'|'month'|'day'
-- encoding, the same CHECK constraint shape, and the same rule that a missing
-- component is an anchor rather than evidence. "2021" stays a year; it is never
-- silently widened into 1 January 2021 (assignment §14).
--
-- ADDITIVE ONLY. Creates one table. No existing table, row, policy or function
-- is altered, and no data is migrated. Safe to re-run: every statement is
-- IF NOT EXISTS or drops and recreates its own policy.

CREATE TABLE IF NOT EXISTS public.profile_projects (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id            uuid NOT NULL REFERENCES public.career_profiles(id) ON DELETE CASCADE,

  -- The employer, when the source establishes one. NULL is a real answer.
  work_experience_id    uuid REFERENCES public.profile_work_experience(id) ON DELETE SET NULL,

  name                  text NOT NULL,
  -- The customer the project was delivered TO. Never the employer.
  client                text,
  -- Who built it, when the CV names them and they are not the employer.
  main_contractor       text,
  -- What the CANDIDATE did on this project — not their job title at the time.
  project_role          text,
  location              text,
  industry              text,
  project_type          text,

  start_date            date,
  end_date              date,
  -- Same encoding as 073. NULL with a date = legacy precision unknown.
  start_date_precision  text,
  end_date_precision    text,

  -- The PROJECT's scope, as supplied.
  scope                 text,
  -- The CANDIDATE's own responsibilities. Kept apart from `scope` on purpose.
  responsibilities      text,
  technologies          text[],
  equipment             text[],
  achievements          text[],

  sort_order            integer NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),

  -- A precision may only be recorded when there is a date, and the anchor must
  -- actually be at that precision. Copied from 073 so both tables enforce the
  -- same rule rather than diverging.
  CONSTRAINT project_start_precision_valid CHECK (
    start_date_precision IS NULL OR (start_date IS NOT NULL AND (
      (start_date_precision = 'year'  AND EXTRACT(MONTH FROM start_date) = 1 AND EXTRACT(DAY FROM start_date) = 1)
      OR (start_date_precision = 'month' AND EXTRACT(DAY FROM start_date) = 1)
      OR start_date_precision = 'day'))),
  CONSTRAINT project_end_precision_valid CHECK (
    end_date_precision IS NULL OR (end_date IS NOT NULL AND (
      (end_date_precision = 'year'  AND EXTRACT(MONTH FROM end_date) = 1 AND EXTRACT(DAY FROM end_date) = 1)
      OR (end_date_precision = 'month' AND EXTRACT(DAY FROM end_date) = 1)
      OR end_date_precision = 'day'))),

  -- A stored project must be identifiable. An empty name is not a project.
  CONSTRAINT project_name_present CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT project_sort_order_valid CHECK (sort_order BETWEEN 0 AND 10000)
);

COMMENT ON TABLE  public.profile_projects IS
  'Structured project experience. work_experience_id NULL means the source did not state an employer — never inferred.';
COMMENT ON COLUMN public.profile_projects.client IS
  'The customer the project served. Must never be written into career_profiles or profile_work_experience as an employer.';
COMMENT ON COLUMN public.profile_projects.scope IS
  'The PROJECT scope as supplied. Distinct from responsibilities, which is the candidate''s own part.';
COMMENT ON COLUMN public.profile_projects.start_date_precision IS
  'year/month/day supplied precision; NULL with a date means legacy precision unknown. Do not backfill.';

-- Owner-only access, identical to the other child tables (011): a row is visible
-- and writable only through a career_profiles row the caller owns. Never RLS alone
-- for privileged paths — the save function also pins profile_id.
ALTER TABLE public.profile_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profile_projects_owner_all ON public.profile_projects;
CREATE POLICY profile_projects_owner_all
  ON public.profile_projects
  FOR ALL
  TO authenticated
  USING ( EXISTS (
    SELECT 1 FROM public.career_profiles cp
    WHERE cp.id = profile_projects.profile_id AND cp.user_id = auth.uid()
  ) )
  WITH CHECK ( EXISTS (
    SELECT 1 FROM public.career_profiles cp
    WHERE cp.id = profile_projects.profile_id AND cp.user_id = auth.uid()
  ) );

-- Same table-level restrictions migration 040 applied to every other table.
REVOKE ALL ON public.profile_projects FROM anon;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.profile_projects FROM authenticated;

-- Helpful for the workspace, which always reads a profile's projects in order.
CREATE INDEX IF NOT EXISTS profile_projects_profile_sort
  ON public.profile_projects (profile_id, sort_order);

-- Keep the schema cache current for PostgREST, as 069 does.
NOTIFY pgrst, 'reload schema';
