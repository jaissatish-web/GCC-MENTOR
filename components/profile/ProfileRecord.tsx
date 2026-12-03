'use client'

import { useId } from 'react'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'
import type { SectionStatus } from './ProfileOverview'

/**
 * A compact, expandable record row — the shared shape for every non-employment
 * record list (2026-12-01).
 *
 * WHY. Work experience already had this: WorkExperienceItem shows role, employer
 * and dates on one line and reveals the fields only when opened. Education,
 * certifications, training and custom entries did NOT — they rendered every
 * field of every record at once, so a candidate with three qualifications and
 * four certificates scrolled through twenty inputs to find one date.
 *
 * This is that same proven pattern, generalised, so those sections stop being
 * walls of inputs without inventing a second interaction model. It is
 * PRESENTATION ONLY — same as WorkExperienceItem, the parent owns the values.
 *
 * Status is carried as a WORD as well as a colour, so it never depends on colour
 * alone (WCAG 2.2 AA).
 */

export interface RecordSummaryLine {
  text: string
  muted?: boolean
}

export function ProfileRecord({
  number,
  title,
  summary,
  lines = [],
  status,
  statusLabel,
  open,
  onToggle,
  actions,
  children,
}: {
  number?: number
  title: string
  summary?: string
  /** Short facts shown on the collapsed row — dates, issuer, level. */
  lines?: readonly RecordSummaryLine[]
  status?: SectionStatus
  statusLabel?: string
  open: boolean
  onToggle: () => void
  /** Row-level controls (remove, reorder). Kept out of the toggle button. */
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  const panelId = useId()
  const attention = status === 'attention' || status === 'missing'

  return (
    <article className="min-w-0 overflow-hidden rounded-card border border-line bg-white">
      <div className="flex flex-col xl:flex-row xl:items-start xl:gap-2">
        <h3 className="w-full min-w-0 xl:flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={onToggle}
            className="flex min-h-16 w-full items-start gap-3 p-3 text-left hover:bg-teal-soft/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal sm:p-3.5"
          >
            {typeof number === 'number' ? (
              <span aria-hidden="true" className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-teal-soft type-caption font-semibold text-teal">
                {number}
              </span>
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-words type-card font-semibold text-ink">{title}</span>
                {attention ? (
                  <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 type-caption font-semibold text-gold-ink">
                    {statusLabel ?? 'Check'}
                  </span>
                ) : null}
              </span>
              {summary ? <span className="mt-1 block break-words type-helper text-ink-soft">{summary}</span> : null}
              {lines.length ? (
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 type-caption">
                  {lines.map((line, i) => (
                    <span key={i} className={line.muted ? 'text-ink-muted' : 'text-ink-soft'}>
                      {line.text}
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1 type-caption font-semibold text-teal">
              <ChevronDownIcon aria-hidden="true" className={cn('size-5 transition-transform', open && 'rotate-180')} />
              <span>{open ? 'Close' : 'Edit'}</span>
            </span>
          </button>
        </h3>
        {/* Row actions live OUTSIDE the toggle: nesting a button inside a button
            is invalid HTML and would swallow the click. */}
        {actions ? <div className="min-w-0 px-3 pb-3 xl:shrink-0 xl:pl-0 xl:pr-2 xl:pt-3">{actions}</div> : null}
      </div>
      <div id={panelId} hidden={!open} className="border-t border-line p-3 sm:p-4">
        <div className="flex flex-col gap-3">{children}</div>
      </div>
    </article>
  )
}

/**
 * One open record at a time, keyed by a stable id.
 *
 * Deliberately NOT an accordion library: the editor already tracks expansion as
 * plain state (see the work-experience section), and adding a dependency for
 * this would be the "unnecessary abstraction" the rules forbid.
 */
export function nextOpenKey(current: string | null, key: string): string | null {
  return current === key ? null : key
}
