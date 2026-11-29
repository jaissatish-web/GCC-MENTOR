import 'server-only'

import { createServiceRoleClient } from '@/lib/supabase/serviceAdmin'

/**
 * Platform user numbers for the admin dashboard (2026-11-29).
 *
 * WHY THIS EXISTS
 * The admin panel could only search one person at a time. The founder needs the
 * shape of the whole platform — how many registered, how many are actually
 * using it, and when people arrive — to run the product rather than query it.
 *
 * WHERE THE NUMBERS COME FROM
 * public.admin_users_overview (migration 081). Counting happens inside
 * Postgres because auth.users is not readable through PostgREST and pulling
 * every account into the server process just to count it would not scale.
 *
 * PRIVACY
 * The function returns counts and a per-day signup series only — no email, no
 * phone, no name, no user id. Nothing here can leak candidate data, which is
 * why this is safe to render without the PII access log that per-user detail
 * requires.
 */

export interface SignupPoint {
  date: string
  count: number
}

export interface UserOverview {
  totalUsers: number
  active7d: number
  active30d: number
  new7d: number
  new30d: number
  withProfile: number
  usedAi: number
  /** Signed up but has never signed in since — the group worth watching. */
  neverSignedIn: number
  signupsByDay: SignupPoint[]
  generatedAt: string | null
}

const EMPTY: UserOverview = {
  totalUsers: 0,
  active7d: 0,
  active30d: 0,
  new7d: 0,
  new30d: 0,
  withProfile: 0,
  usedAi: 0,
  neverSignedIn: 0,
  signupsByDay: [],
  generatedAt: null,
}

/** Coerce a jsonb number that may arrive as a string from Postgres count(). */
function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

export async function loadUserOverview(adminId: string): Promise<UserOverview> {
  try {
    const { data, error } = await createServiceRoleClient({ fresh: true })
      .rpc('admin_users_overview', { p_admin: adminId })
      .maybeSingle<Record<string, unknown>>()

    if (error || !data) {
      if (error) console.error('loadUserOverview error', error.message)
      return EMPTY
    }

    /* Postgres count() returns bigint, which PostgREST may serialise as a
     * string. Normalise once here so every consumer can treat these as numbers
     * rather than repeating the coercion at each call site. */
    const series = Array.isArray(data.signups_by_day) ? data.signups_by_day : []

    return {
      totalUsers: num(data.total_users),
      active7d: num(data.active_7d),
      active30d: num(data.active_30d),
      new7d: num(data.new_7d),
      new30d: num(data.new_30d),
      withProfile: num(data.with_profile),
      usedAi: num(data.used_ai),
      neverSignedIn: num(data.never_signed_in),
      signupsByDay: series.map((point) => {
        const row = point as Record<string, unknown>
        return { date: String(row.date ?? ''), count: num(row.count) }
      }),
      generatedAt: typeof data.generated_at === 'string' ? data.generated_at : null,
    }
  } catch (error) {
    console.error('loadUserOverview failed', error instanceof Error ? error.message : 'unknown')
    return EMPTY
  }
}

/** Percentage of a total, guarded against divide-by-zero. */
export function share(part: number, total: number): number {
  if (!total || total <= 0) return 0
  return Math.round((part / total) * 100)
}
