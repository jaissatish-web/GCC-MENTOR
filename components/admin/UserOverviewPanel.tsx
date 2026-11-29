import type { ReactNode } from 'react'
import type { SignupPoint } from '@/lib/admin/userOverview'

/**
 * Platform overview tiles and signup chart for /admin (2026-11-29).
 *
 * WHY IT LOOKS LIKE THIS
 * The founder's feedback on the existing admin pages was that they are visually
 * flat and hard to control: everything is the same weight, so nothing draws the
 * eye and there is no sense of the platform's health at a glance. These tiles
 * give each number a colour and a size that match its importance, and state
 * plainly what the number counts — so the panel can be read, not decoded.
 *
 * Server component. No client JavaScript, no charting dependency: the signup
 * series is drawn as divs with a height, which keeps the page light and works
 * without hydration.
 */

type Tone = 'brand' | 'info' | 'accent' | 'success'

const TONES: Record<Tone, { bg: string; ring: string; icon: string; bar: string }> = {
  brand: { bg: '#e7f5f3', ring: '#9fd8d2', icon: '#087f76', bar: '#0f6b5d' },
  info: { bg: '#edf3ff', ring: '#bcd3ff', icon: '#2563eb', bar: '#2563eb' },
  accent: { bg: '#fff4e5', ring: '#f6d9a8', icon: '#b45309', bar: '#d97706' },
  success: { bg: '#e9f7ee', ring: '#a9dfbe', icon: '#15803d', bar: '#15803d' },
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-GB').format(value)
}

export function MetricTile({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string
  value: number
  hint: string
  tone: Tone
  icon: ReactNode
}) {
  const t = TONES[tone]
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: 16,
        borderRadius: 14,
        background: t.bg,
        boxShadow: `inset 0 0 0 1px ${t.ring}`,
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: t.icon }}>
        {icon}
        <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.04em', textTransform: 'uppercase' }}>
          {label}
        </span>
      </span>
      <strong style={{ fontSize: 32, lineHeight: 1.05, color: '#12211d', fontVariantNumeric: 'tabular-nums' }}>
        {formatNumber(value)}
      </strong>
      {/* The hint answers "what does this number actually mean", which is the
          question the old flat rows left unanswered. */}
      <span style={{ fontSize: 12, lineHeight: 1.4, color: '#4b5b56' }}>{hint}</span>
    </div>
  )
}

export function ShareBar({ label, part, total, tone }: { label: string; part: number; total: number; tone: Tone }) {
  const t = TONES[tone]
  const pct = total > 0 ? Math.round((part / total) * 100) : 0
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
        <span style={{ color: '#12211d', fontWeight: 600 }}>{label}</span>
        <span style={{ color: '#4b5b56', fontVariantNumeric: 'tabular-nums' }}>
          {formatNumber(part)} of {formatNumber(total)} · {pct}%
        </span>
      </div>
      <div style={{ height: 10, borderRadius: 999, background: '#eceff1', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: t.bar, borderRadius: 999 }} />
      </div>
    </div>
  )
}

/**
 * Signups per day. A div bar chart rather than a library: 30 bars of plain
 * markup cost nothing, need no JavaScript, and print and scale fine.
 */
export function SignupChart({ series }: { series: SignupPoint[] }) {
  if (series.length === 0) {
    return (
      <p style={{ margin: 0, fontSize: 13, color: '#4b5b56' }}>
        No signup history available yet.
      </p>
    )
  }

  const peak = Math.max(...series.map((point) => point.count), 1)
  const total = series.reduce((sum, point) => sum + point.count, 0)

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 132 }} role="img"
        aria-label={`Signups per day for the last ${series.length} days, ${total} in total, peak ${peak} in one day`}>
        {series.map((point) => {
          const heightPct = point.count === 0 ? 2 : Math.max(6, Math.round((point.count / peak) * 100))
          return (
            <div
              key={point.date}
              title={`${point.date}: ${point.count}`}
              style={{
                flex: 1,
                minWidth: 0,
                height: `${heightPct}%`,
                background: point.count === 0 ? '#dfe4e2' : '#0f6b5d',
                borderRadius: '3px 3px 0 0',
              }}
            />
          )
        })}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: '#4b5b56' }}>
        {series[0]?.date} to {series[series.length - 1]?.date} · {formatNumber(total)} new{' '}
        {total === 1 ? 'account' : 'accounts'} · busiest day {formatNumber(peak)}
      </p>
    </div>
  )
}
