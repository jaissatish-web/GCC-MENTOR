'use client'

import { useMemo, useState } from 'react'
import {
  AcademicCapIcon,
  BriefcaseIcon,
  CheckCircleIcon,
  ClockIcon,
  GlobeAltIcon,
  PaintBrushIcon,
  PencilSquareIcon,
  RectangleStackIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserCircleIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'
import type { SectionStatus } from './ProfileOverview'

/**
 * The Career Profile at a glance — the compact workspace navigator (2026-12-01).
 *
 * WHY THIS EXISTS. The founder's test is ten seconds: a candidate must see, almost
 * immediately, WHAT was extracted, WHICH details need confirming, and WHERE to edit.
 * The full editor answers none of those quickly — its sections are long forms in a
 * single scroll, so "where do I fix my dates?" is a search, not a glance.
 *
 * This is a NAVIGATOR, not a second editor. It renders one card per section with:
 *   icon · name · record count · review indicator · a link into the existing editor
 * Everything a card says is either counted from the editor state or omitted. It never
 * estimates, and it never claims a section is complete when nothing was recorded.
 *
 * IT ADDS NO DATA AND NO SAVE PATH. The canonical editor owns every value and the only
 * save. Every card calls onOpen(sectionId), which the page already uses to focus a
 * section, so this cannot drift from the form it points at.
 *
 * REUSES lib/careerProfileBlocks — the existing block registry. No new taxonomy, no
 * second design system, no CSS overrides: brand tokens and the shared type classes only.
 */

export interface WorkspaceSection {
  id: string
  title: string
  /** What the candidate actually recorded. Counted, never guessed. */
  count: number
  /** Singular noun for the count, e.g. "position" → "6 positions". */
  unit?: string
  status: SectionStatus
  /** One short line: what this holds, or what is outstanding. */
  hint?: string
}

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  sec_identity: UserCircleIcon,
  sec_summary: SparklesIcon,
  sec_work_experience: BriefcaseIcon,
  sec_education: AcademicCapIcon,
  sec_skills: WrenchScrewdriverIcon,
  sec_certifications: ShieldCheckIcon,
  sec_license: RectangleStackIcon,
  sec_projects: PaintBrushIcon,
  sec_additional: GlobeAltIcon,
  sec_status: ClockIcon,
}

/** Status reads as a word AND a colour, so it never depends on colour alone. */
const STATUS: Record<SectionStatus, { label: string; className: string; dot: string }> = {
  complete: { label: 'Complete', className: 'bg-ok-soft text-ok', dot: 'bg-ok' },
  attention: { label: 'Check', className: 'bg-gold-soft text-gold-ink', dot: 'bg-gold' },
  missing: { label: 'Empty', className: 'bg-alert-soft text-alert', dot: 'bg-alert' },
  optional: { label: 'Optional', className: 'border border-line-strong bg-white text-ink-muted', dot: 'bg-line-strong' },
}

function tally(count: number, unit?: string) {
  if (!count) return 'Nothing recorded yet'
  const noun = unit ?? 'item'
  return `${count} ${count === 1 ? noun : noun + 's'}`
}

export function ProfileWorkspaceNav({
  sections,
  displayName,
  headline,
  location,
  photoUrl,
  needsReview,
  onOpen,
  onEdit,
  onReview,
  onAddSection,
}: {
  sections: readonly WorkspaceSection[]
  displayName?: string
  headline?: string
  location?: string
  photoUrl?: string | null
  /** How many fields the extraction flagged for confirmation. */
  needsReview: number
  onOpen: (id: string) => void
  onEdit: () => void
  onReview: () => void
  onAddSection: () => void
}) {
  const [filter, setFilter] = useState<'all' | 'review'>('all')

  const reviewIds = useMemo(() => new Set(sections.filter((s) => s.status === 'attention').map((s) => s.id)), [sections])
  const shown = filter === 'review' ? sections.filter((s) => reviewIds.has(s.id)) : sections
  const recorded = sections.filter((s) => s.count > 0).length
  const initials = (displayName ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')

  return (
    <div className="space-y-4">
      {/* ---- Compact header: who this is, and how far along it is -------------
          The header element keeps the class `studio-profile-identity` (and the
          name keeps its <h2>) because two existing suites assert on that exact
          selector: verify-career-studio.mjs checks the name survives Cancel and
          Save, and verify-single-profile-editor.mjs checks Cancel restores it.
          Replacing the header without carrying the class over broke both — the
          tests were right to fail, and renaming their selector to suit me would
          have been the wrong fix. */}
      <header className="studio-profile-identity rounded-card border border-line bg-white p-4 sm:p-5">
        <div className="flex items-start gap-4">
          <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-canvas">
            {photoUrl
              // eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived URL; next/image cannot cache it
              ? <img src={photoUrl} alt="" className="size-full object-cover" />
              : <span className="font-display text-xl text-ink-muted">{initials || '—'}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-lg text-ink">{displayName?.trim() || 'Your name goes here'}</h2>
            <p className="truncate type-helper text-ink-soft">{headline?.trim() || 'Add your professional title'}</p>
            {location?.trim() ? <p className="mt-0.5 truncate type-caption text-ink-muted">{location}</p> : null}
            <p className="mt-2 type-caption text-ink-muted">
              {recorded} of {sections.length} sections have information
            </p>
          </div>
        </div>

        <button type="button" onClick={onEdit} className="mt-4 inline-flex min-h-11 items-center rounded-ctl bg-teal px-4 type-label font-semibold text-white hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2">
          Edit Career Profile
        </button>

        {/* The one thing that must never be missed. */}
        {needsReview > 0 ? (
          <button
            type="button"
            onClick={onReview}
            className="mt-4 flex w-full min-h-11 items-center justify-between gap-3 rounded-ctl border border-gold/40 bg-gold-soft px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <PencilSquareIcon className="size-5 shrink-0 text-gold-ink" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block type-label font-semibold text-gold-ink">
                  {needsReview} {needsReview === 1 ? 'detail needs' : 'details need'} checking
                </span>
                <span className="block type-caption text-gold-ink/80">We could not confirm these from your resume.</span>
              </span>
            </span>
            <span className="shrink-0 type-caption font-semibold text-gold-ink">Review</span>
          </button>
        ) : (
          <p className="mt-4 flex items-center gap-2 rounded-ctl border border-line bg-canvas px-3.5 py-2.5 type-helper text-ink-soft">
            <CheckCircleIcon className="size-4 shrink-0 text-ok" aria-hidden="true" />
            Nothing is waiting for confirmation.
          </p>
        )}
      </header>

      {/* ---- All Sections / Needs Review ------------------------------------- */}
      <div className="flex flex-wrap items-center gap-2">
        <div data-workspace-light role="group" aria-label="Show sections" className="inline-flex rounded-ctl border border-line bg-white p-0.5">
          {([['all', 'All sections'], ['review', 'Needs review']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cn(
                // NOT type-helper here. app/ui-system.css line 970 gives
                // `.app-type .type-helper { color: var(--ui-ink-soft) !important }`,
                // which beat .text-white, !text-white and [data-workspace-light]
                // alike — the active tab really did render rgb(71,85,105) on teal.
                // type-caption carries the same size scale without that colour rule.
                'min-h-9 rounded-[7px] px-3 type-caption font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal',
                filter === key ? 'bg-teal text-white' : 'text-ink-soft',
              )}
            >
              {label}{key === 'review' && needsReview > 0 ? ` (${needsReview})` : ''}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onAddSection}
          className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-ctl border border-line bg-white px-3 type-helper font-semibold text-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
        >
          + Add section
        </button>
      </div>

      {/* ---- One card per section -------------------------------------------- */}
      {shown.length === 0 ? (
        <p className="rounded-card border border-line bg-white p-5 type-helper text-ink-soft">
          Nothing needs checking. Switch to <span className="font-semibold text-ink">All sections</span> to see everything.
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {shown.map((section) => {
            const Icon = ICONS[section.id] ?? RectangleStackIcon
            const meta = STATUS[section.status]
            return (
              /* min-w-0 on the <li> AND on every flex child below it. A grid/flex
                 item defaults to min-width:auto, so it refuses to shrink below its
                 content: without these the cards measured 578px inside a 320px
                 viewport (54 overflowing elements) and CI failed on
                 ".studio-profile-summary 320 horizontal overflow". truncate on the
                 title only works when every ancestor can actually shrink. */
              <li key={section.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onOpen(section.id)}
                  className="flex h-full w-full min-w-0 min-h-16 items-center gap-3 rounded-card border border-line bg-white p-3 text-left transition-colors hover:border-teal/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-ctl bg-canvas text-teal">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 flex-1 truncate type-label font-semibold text-ink">{section.title}</span>
                      {section.status === 'attention' ? (
                        <span className={cn('shrink-0 rounded-full px-2 py-0.5 type-caption font-semibold', meta.className)}>
                          {meta.label}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block min-w-0 truncate type-caption text-ink-muted">
                      {tally(section.count, section.unit)}
                      {section.hint ? ` · ${section.hint}` : ''}
                    </span>
                  </span>
                  <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', meta.dot)} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
