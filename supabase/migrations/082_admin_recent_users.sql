-- Admin recent users list (2026-11-29).
--
-- The founder needs to browse and filter accounts by how recently they were
-- active, not only find a person they already know by email or phone. The
-- existing search path takes a query; this returns a filterable list for the
-- administration screen.
--
-- Returns one row per account, newest activity first, with the minimum needed
-- to recognise an account and judge whether it is in use. Email and phone are
-- included because this is the admin user-management screen and those are the
-- identifiers an operator works with; every call is written to the PII access
-- log by lib/admin/piiAccessLog.ts, exactly as the search path is.
--
-- Access mirrors admin_users_overview: the caller passes their own admin id and
-- the function refuses unless that id is a real admin. Execute is granted to
-- service_role only.

create or replace function public.admin_recent_users(
  p_admin uuid,
  p_activity text default 'all',   -- all | active_7d | active_30d | never
  p_limit integer default 50
)
returns table (
  user_id        uuid,
  email          text,
  full_name      text,
  phone          text,
  created_at     timestamptz,
  last_sign_in_at timestamptz,
  has_profile    boolean,
  used_ai        boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_now   timestamptz := statement_timestamp();
begin
  if not exists (
    select 1 from public.profiles
    where user_id = p_admin and is_admin is true
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    u.email::text,
    cp.full_name,
    cp.phone,
    u.created_at,
    u.last_sign_in_at,
    cp.user_id is not null,
    exists (select 1 from public.ai_usage_log a where a.user_id = u.id)
  from auth.users u
  left join public.career_profiles cp on cp.user_id = u.id
  where
    case coalesce(p_activity, 'all')
      when 'active_7d'  then u.last_sign_in_at > v_now - interval '7 days'
      when 'active_30d' then u.last_sign_in_at > v_now - interval '30 days'
      /* "never" means signed up but has not signed in since — the group worth
         looking at when deciding whether onboarding is working. */
      when 'never'      then u.last_sign_in_at is null
      else true
    end
  order by coalesce(u.last_sign_in_at, u.created_at) desc
  limit v_limit;
end;
$$;

revoke all on function public.admin_recent_users(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.admin_recent_users(uuid, text, integer) to service_role;
