'use client'

import type { ReactNode } from 'react'
import { LockClosedIcon, PencilSquareIcon } from '@heroicons/react/24/outline'

export interface WorkspaceSection {
  id: string
  title: string
  content?: ReactNode
}

/** Read-only record. All edits still open the canonical profile editor. */
export function ProfileWorkspaceNav({ sections, displayName, headline, location, photoUrl, onOpen, onEdit }: {
  sections: readonly WorkspaceSection[]
  displayName?: string
  headline?: string
  location?: string
  photoUrl?: string | null
  onOpen: (id: string) => void
  onEdit: () => void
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
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-xl font-medium text-ink">{displayName?.trim() || 'Your Career Profile'}</h2>
            {headline?.trim() ? <p className="break-words type-body text-ink-soft">{headline}</p> : null}
            {location?.trim() ? <p className="break-words type-helper text-ink-muted">{location}</p> : null}
            <p className="mt-1 flex items-center gap-1.5 type-caption text-ink-muted"><LockClosedIcon className="size-4" aria-hidden="true" />Private profile</p>
          </div>
        </div>
        <button type="button" onClick={onEdit} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-ctl border border-teal bg-white px-3 type-helper font-medium text-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal">
          <PencilSquareIcon className="size-4" aria-hidden="true" />Edit Career Profile
        </button>
      </header>
      <ul className="mt-2 divide-y divide-line bg-white">
        {sections.map(section => (
          <li key={section.id} data-saved-profile-section={section.id} className="min-w-0 px-2 py-3 sm:px-4">
            <section aria-labelledby={`saved-${section.id}`}>
              <div className="flex items-center justify-between gap-3">
                <h3 id={`saved-${section.id}`} className="min-w-0 break-words type-card font-medium text-ink">{section.title}</h3>
                <button type="button" onClick={() => onOpen(section.id)} aria-label={`Edit ${section.title}`} className="inline-flex size-11 shrink-0 items-center justify-center rounded-ctl text-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal">
                  <PencilSquareIcon className="size-5" aria-hidden="true" />
                </button>
              </div>
              {section.content ?? <p className="type-helper text-ink-muted">Nothing added yet</p>}
            </section>
          </li>
        ))}
      </ul>
    </div>
  )
}
