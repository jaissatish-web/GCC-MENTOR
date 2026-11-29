import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/adminAuth'
import { searchUsers, listPackages, getTodayRateLimits, listRecentUsers, type UserActivityFilter } from '@/lib/admin/adminData'
import { loadUserOverview } from '@/lib/admin/userOverview'
import { overrideRateLimitAction, grantCreditAction } from '@/app/admin/actions'
import { listCreditsForUser } from '@/lib/admin/credits'
import { grantComplimentaryService } from './complimentaryActions'
import { CREDIT_SERVICES } from '@/lib/credits/services'
import { createServiceRoleClient } from '@/lib/supabase/serviceAdmin'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Pill } from '@/components/ui/Pill'
import { PageShell } from '@/components/layout/PageShell'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  return iso.slice(0, 10)
}

function readableCategory(cat: string | null): string {
  if (!cat) return '—'
  return cat.replace(/_/g, ' ');
}

/**
 * Admin · Find a user (TASK-075 split — moved verbatim from the old
 * monolithic /admin page). Search by phone/email, then for a selected user
 * shows packages, manual credit grant, and rate-limit override. The search
 * result and the selected-user detail all share the same q / user search
 * params and stay together on this one page, exactly as they worked on the
 * old root page.
 */
export default async function UsersPage(
  props: {
    searchParams: Promise<{ q?: string; user?: string; complimentary?: string; activity?: string }>
  }
) {
  const searchParams = await props.searchParams
  const admin = await requireAdmin()
  const { q, user: selectedUserId } = searchParams

  /* Activity filter for the browsable account list (2026-11-29). Defaults to
     'all' so the page is useful without any query string. */
  const activityParam = searchParams.activity
  const activity: UserActivityFilter =
    activityParam === 'active_7d' || activityParam === 'active_30d' || activityParam === 'never'
      ? activityParam
      : 'all'

  const [overview, recentUsers] = await Promise.all([
    loadUserOverview(admin.id),
    listRecentUsers(activity, 50, admin),
  ])

  const results = q ? await searchUsers(q) : []
  // Users can be approved before creating a Career Profile.
  if (q && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.trim())) {
    const { data: account } = await createServiceRoleClient({ fresh: true })
      .rpc('admin_find_monetization_user', { p_admin: admin.id, p_email: q.trim() }).maybeSingle<{
        user_id: string; email: string; signup_date: string
      }>()
    if (account && !results.some(result => result.userId === account.user_id)) {
      results.push({ userId: account.user_id, fullName: null, phone: null, email: account.email,
        readinessScore: null, readinessCategory: null, signupDate: account.signup_date })
    }
  }
  const selectedPackages = selectedUserId
    ? await listPackages({ userId: selectedUserId, limit: 50 }, admin)
    : []
  const selectedRateLimits = selectedUserId ? await getTodayRateLimits(selectedUserId) : []
  const selectedCredits = selectedUserId ? await listCreditsForUser(selectedUserId) : []

  return (
    <PageShell
      title="Users"
      subtitle={`Signed in as ${admin.email ?? admin.id}`}
    >

      {/* ---- Filter the whole account list (2026-11-29) ---------------- */}
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
            Registered accounts
          </h2>
          <span className="text-[12px] text-ink-muted">
            Showing {recentUsers.length} of {overview.totalUsers} · {overview.active7d} active this week
          </span>
        </div>

        {/* Filters are links, not a form: each one is a shareable URL and works
            without JavaScript, matching the search below. */}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter accounts by activity">
          {([
            ['all', 'All', overview.totalUsers],
            ['active_7d', 'Active · 7 days', overview.active7d],
            ['active_30d', 'Active · 30 days', overview.active30d],
            ['never', 'Never signed in', overview.neverSignedIn],
          ] as const).map(([value, label, count]) => (
            <Link
              key={value}
              href={`/admin/users?activity=${value}`}
              aria-current={activity === value ? 'true' : undefined}
              className={
                activity === value
                  ? 'rounded-full bg-teal px-3 py-1.5 text-[12px] font-semibold text-white'
                  : 'rounded-full border border-line bg-white px-3 py-1.5 text-[12px] font-semibold text-ink hover:border-teal'
              }
            >
              {label} · {count}
            </Link>
          ))}
        </div>

        {recentUsers.length === 0 ? (
          <p className="text-sm text-ink-muted type-helper">No accounts match this filter.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {recentUsers.map((u) => (
              <div
                key={u.userId}
                className="flex flex-col gap-2 rounded-card border border-line p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-semibold text-ink">
                    {u.fullName || 'No profile yet'}
                  </span>
                  <span className="truncate text-[12px] text-ink-muted">{u.email || '—'}</span>
                  <span className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                    <span>Joined {fmtDate(u.createdAt)}</span>
                    <span>·</span>
                    <span>{u.lastSignInAt ? `Last sign-in ${fmtDate(u.lastSignInAt)}` : 'Never signed in'}</span>
                    {u.usedAi && <Pill variant="offer" label="Used AI" />}
                    {!u.hasProfile && <Pill variant="risk" label="No profile" />}
                  </span>
                </div>
                <Link
                  href={`/admin/users?user=${u.userId}&q=${encodeURIComponent(u.email ?? '')}`}
                  className="shrink-0 text-[12px] font-semibold text-teal"
                >
                  Manage access and packages →
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>
      {/* ---- Users list (docs/ADMIN.md §2.1) --------------------------- */}
      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
          Find a user
        </h2>
        <form method="get" action="/admin/users" className="flex gap-2">
          <Input
            name="q"
            defaultValue={q ?? ''}
            placeholder="Search by phone or email"
            aria-label="Search by phone or email"
            className="flex-1"
          />
          <Button type="submit" variant="primary">
            Search
          </Button>
        </form>

        {q ? (
          results.length === 0 ? (
            <p className="text-sm text-ink-muted type-helper">No matches for &ldquo;{q}&rdquo;.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {results.map((r) => (
                <div
                  key={r.userId}
                  className="flex flex-col gap-2 rounded-card border border-line p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-ink">
                      {r.fullName || 'Unnamed profile'}
                    </span>
                    <span className="text-[12px] text-ink-muted">
                      {r.phone || '—'} · {r.email || '—'}
                    </span>
                    <span className="text-[12px] text-ink-muted">
                      Readiness: {r.readinessScore ?? '—'} ({readableCategory(r.readinessCategory)}) ·
                      Signed up {fmtDate(r.signupDate)}
                    </span>
                  </div>
                  <Link
                    href={`/admin/users?${new URLSearchParams({ q: q ?? '', user: r.userId }).toString()}`}
                    className="text-[12px] font-semibold text-teal"
                  >
                    Manage access and packages →
                  </Link>
                </div>
              ))}
            </div>
          )
        ) : (
          <p className="text-sm text-ink-muted type-helper">
            Search for a user to view their packages or override their rate limit.
          </p>
        )}
      </Card>

      {/* ---- Selected user: packages + rate limit ---------------------- */}
      {selectedUserId ? (
        <>
          <section id="complimentary-service" className="scroll-mt-4">
            <Card className="flex flex-col gap-4 p-5">
              <div>
                <h2 className="type-card text-ink">Complimentary service access</h2>
                <p className="mt-1 type-helper text-ink-soft">Approve free uses for this user. Service availability and AI usage limits still apply.</p>
              </div>
              {searchParams.complimentary === 'granted' && <p role="status" className="type-helper text-ok">Complimentary access granted.</p>}
              {searchParams.complimentary === 'error' && <p role="alert" className="type-helper text-alert">Access could not be granted. Check the service, quantity and reason, then retry.</p>}
              <form action={grantComplimentaryService} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="user" value={selectedUserId} />
                <input type="hidden" name="q" value={q ?? ''} />
                <input type="hidden" name="operation" value={crypto.randomUUID()} />
                <label className="grid gap-1 type-label">Premium service
                  <select className="min-h-11 rounded-ctl border border-line bg-white px-3" name="service" required>
                    {Object.entries(CREDIT_SERVICES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 type-label">Free uses
                  <Input name="uses" type="number" min={1} max={50} defaultValue={1} required />
                </label>
                <label className="grid gap-1 type-label sm:col-span-2">Reason
                  <Input name="reason" maxLength={500} required />
                </label>
                <Button type="submit" variant="primary" className="justify-self-start">Grant free access</Button>
              </form>
              <Link className="type-label text-teal underline" href={'/admin/referrals?user=' + encodeURIComponent(selectedUserId)}>View referral activity and wallet</Link>
            </Card>
          </section>
          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
              Packages — read-only (docs/ADMIN.md §2.2)
            </h2>
            {selectedPackages.length === 0 ? (
              <p className="text-sm text-ink-muted type-helper">No packages for this user.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {selectedPackages.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-1 rounded-card border border-line p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-ink">{p.targetJobTitle}</span>
                      <span className="text-[12px] text-ink-muted">
                        {p.targetCountry ?? 'No country'} · created {fmtDate(p.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Pill variant={p.status} label={p.status.replace(/_/g, ' ')} />
                      <Pill variant={p.isPaid ? 'offer' : 'risk'} label={p.isPaid ? 'Paid' : 'Unpaid'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* ---- Manual credit grant (docs/ADMIN.md §2.3) ---------------- */}
          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
              Grant a free optimization (docs/ADMIN.md §2.3)
            </h2>
            <p className="text-[12px] text-ink-muted type-caption">
              The fix for &ldquo;I paid but something broke&rdquo;. One grant = one free
              optimization; it is applied automatically the next time this user optimizes.
              Every grant is logged with your admin ID, the reason, and the timestamp.
            </p>
            <form action={grantCreditAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="userId" value={selectedUserId} />
              <input type="hidden" name="q" value={q ?? ''} />
              <Input name="reason" label="Reason (required)" required className="flex-1" />
              <Button type="submit" variant="secondary">
                Grant credit
              </Button>
            </form>

            {selectedCredits.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <div className="text-[12px] font-semibold uppercase tracking-wide text-ink-muted">
                  Grant history
                </div>
                {selectedCredits.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-ctl border border-line px-3 py-2 text-[12px]"
                  >
                    <span className="text-ink-soft">
                      {c.grantedAt.slice(0, 10)} · {c.reason}
                    </span>
                    <Pill
                      variant={c.consumedAt ? 'applied' : 'shortlisted'}
                      label={c.consumedAt ? `Used ${c.consumedAt.slice(0, 10)}` : 'Available'}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-ink-muted type-caption">No credits granted to this user yet.</p>
            )}
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
              Rate-limit override (docs/ADMIN.md §2.4) — today only
            </h2>
            <div className="flex flex-col gap-4">
              {selectedRateLimits.map((rl) => (
                <form
                  key={rl.action}
                  action={overrideRateLimitAction}
                  className="flex flex-col gap-2 rounded-card border border-line p-3"
                >
                  <input type="hidden" name="userId" value={selectedUserId} />
                  <input type="hidden" name="action" value={rl.action} />
                  <input type="hidden" name="q" value={q ?? ''} />
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-ink">
                      {rl.action.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[12px] text-ink-muted">
                      {rl.count} used today
                      {rl.limitOverride != null ? ` · override: ${rl.limitOverride}` : ' · default limit'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <Input
                      name="override"
                      type="number"
                      min={0}
                      label="New limit for today (blank = clear override)"
                      className="max-w-[220px]"
                    />
                    <Input name="reason" label="Reason (required)" required className="flex-1" />
                    <Button type="submit" variant="secondary">
                      Save
                    </Button>
                  </div>
                </form>
              ))}
            </div>
          </Card>
        </>
      ) : null}
    </PageShell>
  );
}
