'use client'

import {
  AcademicCapIcon,
  BriefcaseIcon,
  CheckCircleIcon,
  FolderOpenIcon,
  LanguageIcon,
  PencilSquareIcon,
  ShieldCheckIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'

/**
 * What we found in your CV — the ten-second summary (2026-12-02).
 *
 * THE FOUNDER'S TEST, made concrete. Within about ten seconds of the extraction
 * landing, a first-time user must know:
 *   1. whether the CV was processed at all
 *   2. what GCC Mentor extracted
 *   3. what was organised
 *   4. which details need confirming
 *   5. where to edit
 *   6. how to save
 *
 * Every number here is a length of a real array from the editor. Nothing is
 * estimated, no percentage is invented, and a section with zero records is shown
 * as "none found" rather than hidden — an absent certificate is information too,
 * and hiding it would make the extraction look more complete than it is.
 *
 * Deliberately NOT a chart or a score. The founder asked for counts and icons
 * instead of paragraphs, and a progress ring would imply a completeness judgement
 * the product has no basis for.
 */

export interface ExtractionCount {
  key: string
  label: string
  count: number
  /** Singular noun, e.g. "position" → "9 positions". */
  unit: string
  /** Explicit plural, for nouns that do not take a plain "s" ("entry" → "entries"). */
  unitPlural?: string
  /** True when this section exists in the CV but needs the user's eye. */
  needsCheck?: boolean
}

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  work: BriefcaseIcon,
  skills: WrenchScrewdriverIcon,
  education: AcademicCapIcon,
  certifications: ShieldCheckIcon,
  projects: FolderOpenIcon,
  additional: LanguageIcon,
}

export function ExtractionSummary({
  counts,
  needsReview,
  onReview,
  onEdit,
  className,
}: {
  counts: readonly ExtractionCount[]
  /** How many details the reader flagged for confirmation. */
  needsReview: number
  onReview: () => void
  onEdit: () => void
  className?: string
}) {
  const recorded = counts.filter((c) => c.count > 0)
  const total = counts.reduce((n, c) => n + c.count, 0)

  return (
    <section
      aria-labelledby="extraction-summary-heading"
      className={cn('rounded-card border border-line bg-white p-4 sm:p-5', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="type-caption font-bold uppercase tracking-[0.14em] text-teal">Your CV has been read</p>
          <h2 id="extraction-summary-heading" className="mt-1 font-display text-lg text-ink sm:text-xl">
            {total > 0 ? `We organised ${total} ${total === 1 ? 'detail' : 'details'} from your resume` : 'We did not find professional details in this resume'}
          </h2>
          <p className="mt-1 type-helper text-ink-soft">
            {recorded.length} of {counts.length} sections have information. Check anything marked, then save.
          </p>
        </div>

        {/* The two things a user must be able to do, always visible. */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {needsReview > 0 ? (
            <button
              type="button"
              onClick={onReview}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-ctl border border-gold/40 bg-gold-soft px-3 type-helper font-semibold text-gold-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              <PencilSquareIcon className="size-4" aria-hidden="true" />
              Check {needsReview}
            </button>
          ) : (
            <span className="inline-flex min-h-11 items-center gap-1.5 rounded-ctl border border-line bg-canvas px-3 type-helper font-semibold text-ink-soft">
              <CheckCircleIcon className="size-4 text-ok" aria-hidden="true" />
              Nothing to check
            </span>
          )}
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex min-h-11 items-center rounded-ctl bg-teal px-3 type-helper font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          >
            Review &amp; edit
          </button>
        </div>
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {counts.map((c) => {
          const Icon = ICONS[c.key] ?? FolderOpenIcon
          const empty = c.count === 0
          return (
            <li
              key={c.key}
              className={cn(
                'min-w-0 rounded-ctl border p-3',
                empty ? 'border-line bg-canvas' : 'border-line bg-white',
                c.needsCheck && !empty && 'border-gold/40 bg-gold-soft/40',
              )}
            >
              <span className="flex items-center gap-2">
                <Icon className={cn('size-4 shrink-0', empty ? 'text-ink-muted' : 'text-teal')} aria-hidden="true" />
                {c.needsCheck && !empty ? (
                  <span className="shrink-0 rounded-full bg-gold-soft px-1.5 py-0.5 type-caption font-semibold text-gold-ink">Check</span>
                ) : null}
              </span>
              <span className="mt-2 block font-display text-xl leading-none text-ink">{c.count}</span>
              <span className="mt-1 block break-words type-caption text-ink-soft">{c.label}</span>
              <span className="mt-0.5 block type-caption text-ink-muted">
                {empty ? 'none found' : c.count === 1 ? c.unit : (c.unitPlural ?? `${c.unit}s`)}
              </span>
            </li>
          )
        })}
      </ul>

      <p className="mt-3 type-caption text-ink-muted">
        Only what your resume states was filled in. Anything it left out stays blank for you to add.
      </p>
    </section>
  )
}
