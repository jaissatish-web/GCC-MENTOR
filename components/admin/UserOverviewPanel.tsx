import type { ReactNode } from 'react'
import type { SignupPoint } from '@/lib/admin/userOverview'
import styles from './UserOverviewPanel.module.css'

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
 * TYPOGRAPHY
 * Sizes, weights and line heights come from the central tokens in
 * app/typography.css through a CSS module, never from inline styles. An earlier
 * version of this file set fontSize inline and was correctly rejected by
 * scripts/verify-typography-source.mjs — the gate exists to stop exactly that
 * kind of drift, so the styling moved into the stylesheet rather than the rule
 * being worked around.
 *
 * Server component. No client JavaScript and no charting dependency: the signup
 * series is drawn as divs with a height, which keeps the page light and works
 * without hydration.
 */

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
  tone: 'brand' | 'info' | 'accent' | 'success'
  icon: ReactNode
}) {
  return (
    <div className={styles.tile} data-tone={tone}>
      <span className={styles.tileLabel}>
        {icon}
        {label}
      </span>
      <strong className={styles.tileValue}>
        {new Intl.NumberFormat('en-GB').format(value)}
      </strong>
      {/* The hint answers "what does this number actually mean", which is the
          question the old flat rows left unanswered. */}
      <span className={styles.tileHint}>{hint}</span>
    </div>
  )
}

export function ShareBar({
  label,
  part,
  total,
  tone,
}: {
  label: string
  part: number
  total: number
  tone: 'brand' | 'info' | 'accent' | 'success'
}) {
  const pct = total > 0 ? Math.round((part / total) * 100) : 0
  return (
    <div className={styles.shareRow}>
      <div className={styles.shareHead}>
        <span className={styles.shareLabel}>{label}</span>
        <span className={styles.shareCount}>
          {new Intl.NumberFormat('en-GB').format(part)} of{' '}
          {new Intl.NumberFormat('en-GB').format(total)} · {pct}%
        </span>
      </div>
      <div className={styles.shareTrack}>
        <div className={styles.shareFill} data-tone={tone} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/**
 * Signups per day. A div bar chart rather than a library: 30 bars of plain
 * markup cost nothing, need no JavaScript, and scale and print fine.
 */
export function SignupChart({ series }: { series: SignupPoint[] }) {
  if (series.length === 0) {
    return <p className={styles.chartEmpty}>No signup history available yet.</p>
  }

  const peak = Math.max(...series.map((point) => point.count), 1)
  const total = series.reduce((sum, point) => sum + point.count, 0)

  return (
    <div className={styles.chartWrap}>
      <div
        className={styles.chart}
        role="img"
        aria-label={`Signups per day for the last ${series.length} days, ${total} in total, peak ${peak} in one day`}
      >
        {series.map((point) => (
          <div
            key={point.date}
            title={`${point.date}: ${point.count}`}
            data-empty={point.count === 0}
            className={styles.bar}
            /* Height is the data, so it stays inline; only typography is
               tokenised. */
            style={{ height: `${point.count === 0 ? 2 : Math.max(6, Math.round((point.count / peak) * 100))}%` }}
          />
        ))}
      </div>
      <p className={styles.chartCaption}>
        {series[0]?.date} to {series[series.length - 1]?.date} ·{' '}
        {new Intl.NumberFormat('en-GB').format(total)} new{' '}
        {total === 1 ? 'account' : 'accounts'} · busiest day {new Intl.NumberFormat('en-GB').format(peak)}
      </p>
    </div>
  )
}
