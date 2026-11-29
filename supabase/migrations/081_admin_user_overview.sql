-- Admin user overview (2026-11-29).
--
-- The founder needs to see how many people are registered, how many are
-- actually using the platform, and when they signed up, so the admin panel
-- reports real numbers instead of a search box that only answers one query at
-- a time.
--
-- WHY A FUNCTION RATHER THAN A VIEW OR CLIENT QUERIES
-- auth.users is not readable through PostgREST with the anon key, and the
-- service-role client cannot aggregate across it without pulling every row into
-- the server process. A security-definer function does the counting inside
-- Postgres and returns a small jsonb object, which also means the numbers are
-- computed in one consistent snapshot rather than from several round trips.
--
-- PRIVACY
-- The function returns counts and a per-day signup series only. It never
-- returns an email, a phone number, a name or a user id, so calling it cannot
-- expose candidate data. Per-user detail continues to come from the existing
-- search path, which is bounded and logged by lib/admin/piiAccessLog.ts.
--
-- ACCESS
-- Mirrors admin_monetization_summary: the caller passes their own admin user id
-- and the function refuses unless that id is a real admin. Execute is granted
-- to service_role only; the browser never calls this directly.

create or replace function public.admin_users_overview(p_admin uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_total        bigint;
  v_active_7d    bigint;
  v_active_30d   bigint;
  v_new_7d       bigint;
  v_new_30d      bigint;
  v_with_profile bigint;
  v_used_ai      bigint;
  v_never        bigint;
  v_series       jsonb;
begin
  -- Same gate as the monetization functions: an id that is not an admin gets
  -- no data and a clear refusal, never a partial answer.
  if not exists (
    select 1 from public.profiles
    where user_id = p_admin and is_admin is true
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select count(*) into v_total from auth.users;

  -- "Active" means signed in recently. last_sign_in_at is maintained by
  -- Supabase Auth itself, so this needs no additional tracking table.
  select count(*) into v_active_7d
    from auth.users
   where last_sign_in_at > statement_timestamp() - interval '7 days';

  select count(*) into v_active_30d
    from auth.users
   where last_sign_in_at > statement_timestamp() - interval '30 days';

  select count(*) into v_new_7d
    from auth.users
   where created_at > statement_timestamp() - interval '7 days';

  select count(*) into v_new_30d
    from auth.users
   where created_at > statement_timestamp() - interval '30 days';

  -- A Career Profile row is created when someone completes onboarding, so this
  -- is the honest measure of "finished setting up" rather than "signed up".
  select count(*) into v_with_profile from public.career_profiles;

  -- Distinct accounts that have actually consumed an AI task. ai_usage_log is
  -- the existing ledger written by the AI pipeline; user_id is NOT NULL there
  -- (migration 013), so every row counts.
  select count(distinct user_id) into v_used_ai from public.ai_usage_log;

  -- Signed up but never came back. Surfaced because it is the clearest signal
  -- that onboarding is losing people between registration and first use.
  select count(*) into v_never
    from auth.users
   where last_sign_in_at is null;

  -- Signups per day for the last 30 days, oldest first, with zero-filled gaps
  -- so the chart has a point for every day rather than skipping quiet ones.
  select coalesce(jsonb_agg(jsonb_build_object('date', d.day, 'count', coalesce(c.n, 0)) order by d.day), '[]'::jsonb)
    into v_series
    from (
      select (statement_timestamp() - (n || ' days')::interval)::date as day
        from generate_series(29, 0, -1) as n
    ) d
    left join (
      select created_at::date as day, count(*) as n
        from auth.users
       where created_at > statement_timestamp() - interval '30 days'
       group by created_at::date
    ) c on c.day = d.day;

  return jsonb_build_object(
    'total_users',       v_total,
    'active_7d',         v_active_7d,
    'active_30d',        v_active_30d,
    'new_7d',            v_new_7d,
    'new_30d',           v_new_30d,
    'with_profile',      v_with_profile,
    'used_ai',           v_used_ai,
    'never_signed_in',   v_never,
    'signups_by_day',    v_series,
    'generated_at',      statement_timestamp()
  );
end;
$$;

revoke all on function public.admin_users_overview(uuid) from public, anon, authenticated;
grant execute on function public.admin_users_overview(uuid) to service_role;
