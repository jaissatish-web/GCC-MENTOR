'use client'

import type { ReactNode } from 'react'
import { ChevronDownIcon, LockClosedIcon, PencilSquareIcon } from '@heroicons/react/24/outline'

import { employmentEndLabel } from '@/lib/employmentStatus'

interface TimelineRole {
  key: string
  role: string
  company: string
  location: string
  start_date: string
  end_date: string
  end_date_unconfirmed?: boolean
  description: string
  highlights: string
}

function readableDate(value: string) {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value)
  if (!match) return value
  const month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(match[2]) - 1]
  if (!month) return value
  return [match[3] ? Number(match[3]) : '', month, match[1]].filter(Boolean).join(' ')
}

/** Sort once for presentation in the caller, and preserve all saved text behind a disclosure. */
export function ExperienceTimeline({ roles }: { roles: readonly TimelineRole[] }) {
  const entries = roles.filter(role => [role.role, role.company, role.location, role.start_date, role.end_date, role.description, role.highlights].some(value => value.trim()))
  if (!entries.length) return <p className="type-helper text-ink-muted">Nothing added yet</p>
  return <ul className="saved-experience-timeline" aria-label="Experience, newest first">
    {entries.map(role => {
      const end = role.start_date || role.end_date ? employmentEndLabel(role, readableDate) : ''
      const dates = role.start_date ? `${readableDate(role.start_date)} – ${end}` : end ? `Until ${end}` : 'Dates not provided'
      const context = [role.company, role.location].filter(value => value.trim()).join(' · ')
      const highlights = role.highlights.split(/\r?\n/).map(value => value.trim()).filter(Boolean)
      return <li key={role.key} className="saved-experience-entry">
        <span className="saved-experience-date type-caption">{dates}</span>
        <p data-role-title className="type-label">{role.role.trim() || 'Role not provided'}</p>
        {context ? <p className="type-helper text-ink-soft">{context}</p> : null}
        {role.description.trim() || highlights.length ? <details className="saved-experience-details">
          <summary className="type-helper" aria-label={`Details for ${role.role || role.company || 'this role'}`}><span className="saved-expand">Show details</span><span className="saved-collapse">Hide details</span><ChevronDownIcon className="size-4" aria-hidden="true" /></summary>
          {role.description.trim() ? <p className="whitespace-pre-wrap type-body text-ink-soft">{role.description}</p> : null}
          {highlights.length ? <ul className="mb-2 mt-1 list-disc space-y-1 pl-5 type-body text-ink-soft">{highlights.map((highlight, index) => <li key={index}>{highlight}</li>)}</ul> : null}
        </details> : null}
      </li>
    })}
  </ul>
}

export interface WorkspaceSection {
  id: string
  title: string
  count?: number
  content?: ReactNode
}

/** Read-only record. All edits still open the canonical profile editor. */
export function ProfileWorkspaceNav({ sections, displayName, headline, location, photoUrl, onOpen, onEdit, activeEdit, inlinePanel, savedSection }: {
  sections: readonly WorkspaceSection[]
  displayName?: string
  headline?: string
  location?: string
  photoUrl?: string | null
  onOpen: (id: string) => void
  onEdit: () => void
  activeEdit?: string | null
  inlinePanel?: ReactNode
  savedSection?: string | null
}) {
  const initials = (displayName ?? '').trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '').join('')
  return (
    <div className="mx-auto w-full max-w-3xl" data-saved-profile-content>
      <header className="studio-profile-identity saved-profile-intro">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-teal-soft">
            {photoUrl
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed photo URL
              ? <img src={photoUrl} alt="" className="size-full object-cover" />
              : <span className="font-display text-xl text-teal">{initials || '—'}</span>}
          </div>
          <div className="saved-profile-identity-copy min-w-0 flex-1">
            <h2 className="break-words text-xl font-medium">{displayName?.trim() || 'Your Career Profile'}</h2>
            {headline?.trim() ? <p className="break-words type-body">{headline}</p> : null}
            {location?.trim() ? <p className="break-words type-helper">{location}</p> : null}
            <p className="mt-1 flex items-center gap-1.5 type-caption"><LockClosedIcon className="size-4" aria-hidden="true" />Private profile</p>
          </div>
        </div>
        <button type="button" onClick={onEdit} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-ctl border border-teal bg-white px-3 type-helper font-medium text-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal">
          <PencilSquareIcon className="size-4" aria-hidden="true" />Edit Career Profile
        </button>
      </header>
      <nav className="profile-quick-sections" aria-label="Jump around Career Profile">
        <a href="#saved-sec_work_experience">Experience</a>
        <a href="#saved-sec_projects">Projects</a>
        <a href="#saved-sec_skills">Skills &amp; keywords</a>
      </nav>
      <ul className="mt-2 divide-y divide-line bg-white">
        {sections.map(section => (
          <li key={section.id} data-saved-profile-section={section.id} className="min-w-0 px-2 py-3 sm:px-4">
            <section aria-labelledby={`saved-${section.id}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2"><h3 id={`saved-${section.id}`} className="min-w-0 break-words type-card font-medium text-ink">{section.title}</h3>
                  {typeof section.count === 'number' ? <span className="profile-section-count type-caption" aria-label={`${section.count} saved entries`}>{section.count}</span> : null}
                </div>
                <button type="button" onClick={() => onOpen(section.id)} id={`edit-saved-${section.id}`} aria-label={`Edit ${section.title}`} aria-expanded={activeEdit === section.id} aria-controls={activeEdit === section.id ? `saved-inline-${section.id}` : undefined} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-ctl px-2 type-helper text-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal">
                  <PencilSquareIcon className="size-4" aria-hidden="true" />{activeEdit === section.id ? 'Editing' : 'Edit'}
                </button>
              </div>
              {activeEdit === section.id ? <div id={`saved-inline-${section.id}`}>{inlinePanel}</div>
                : section.content ?? <p className="type-helper text-ink-muted">Nothing added yet</p>}
              {savedSection === section.id ? <p role="status" className="mt-1 type-caption text-teal">Changes saved.</p> : null}
            </section>
          </li>
        ))}
      </ul>
    </div>
  )
}
