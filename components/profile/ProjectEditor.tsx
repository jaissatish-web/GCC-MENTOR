'use client'

import { TrashIcon } from '@heroicons/react/24/outline'
import type { DatePrecision } from '@/lib/profileDatePrecision'
import { ProfileRecord } from './ProfileRecord'

/**
 * The structured project editor (2026-12-02).
 *
 * A Gulf CV is often a list of PROJECTS rather than employers — an engineer moves
 * between shutdowns, packages and sites, and the project is the unit a recruiter
 * recognises. `profile_additional_information` previously flattened each one into
 * a single text value, losing which part was the project's scope, which was the
 * candidate's own work, and who was the client rather than the employer.
 *
 * TWO DISTINCTIONS THIS ENFORCES IN THE UI, not only in the prompt:
 *
 *   Client vs Employer — client is the customer the project served. It is its own
 *   field and is never written into an employment record. The employment link is
 *   a separate, explicit choice, and "Not linked" is a first-class option because
 *   the source often does not establish one.
 *
 *   Scope vs Responsibilities — scope is what the PROJECT covered; responsibilities
 *   are what the CANDIDATE personally did. Separate textareas, with helper text
 *   that says so, because they read similarly and are the easiest pair to conflate.
 *
 * PRESENTATION ONLY. The parent owns every value; this renders and calls back.
 * Reuses ProfileRecord, the same expandable row every other section uses, so the
 * interaction is not new to the user.
 *
 * `EditableProject` mirrors the page's other Editable* row types: a stable `key`
 * for React and for expansion state, plus the optional server `id` so an existing
 * row updates in place instead of being deleted and reinserted.
 */

export interface EditableProject {
  /** Client-side identity for React and expansion. Never sent to the server. */
  key: string
  /** Server row id, present once the project has been saved. */
  id?: string
  name: string
  technologies: string
  equipment: string
  achievements: string
  client: string
  main_contractor: string
  project_role: string
  location: string
  industry: string
  project_type: string
  start_date_precision?: DatePrecision | null
  end_date_precision?: DatePrecision | null
  start_date: string | null
  end_date: string | null
  scope: string
  responsibilities: string
  /** The employment row this belongs to, when the user has linked it. */
  work_experience_id: string | null
}

export interface ProjectEditorProps {
  projects: readonly EditableProject[]
  /** Employment rows the user can link a project to. */
  jobs: readonly { key: string; role: string; company: string }[]
  openKey: string | null
  onToggle: (key: string) => void
  onChange: (key: string, patch: Partial<EditableProject>) => void
  onRemove: (key: string) => void
  onAdd: () => void
  /** Every field-level confirmation, rendered above the rows. */
  header?: React.ReactNode
  disabled?: boolean
}

const field = 'w-full rounded-ctl border border-line bg-white px-3 py-2 type-helper text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal disabled:bg-canvas'
const label = 'field-label'

/** How complete a project row is. Advisory only — never blocks saving. */
function completeness(p: EditableProject): { status: 'complete' | 'attention'; label: string } {
  const missing: string[] = []
  if (!(p.name ?? '').trim()) missing.push('a name')
  if (!(p.scope ?? '').trim() && !(p.responsibilities ?? '').trim()) missing.push('what you did')
  if (!p.start_date) missing.push('dates')
  return missing.length
    ? { status: 'attention', label: `Add ${missing.join(' and ')}` }
    : { status: 'complete', label: 'Complete' }
}

export function ProjectEditor({
  projects, jobs, openKey, onToggle, onChange, onRemove, onAdd, header, disabled,
}: ProjectEditorProps) {
  return (
    <div className="flex flex-col gap-3">
      {header}

      {projects.length === 0 ? (
        <p className="rounded-card border border-line bg-canvas p-4 type-helper text-ink-soft">
          No projects yet. Most resumes do not list any — add one only if you worked on a named
          package, site, shutdown or system. Ordinary duties belong in your employment history.
        </p>
      ) : null}

      {projects.map((p, i) => {
        const c = completeness(p)
        return (
          <ProfileRecord
            key={p.key}
            number={i + 1}
            title={(p.name ?? '').trim() || `Project ${i + 1}`}
            summary={(p.client ?? '').trim() ? `Client: ${p.client}` : 'No client stated in your resume'}
            lines={[
              ...(p.project_role?.trim() ? [{ text: p.project_role.trim() }] : []),
              ...(p.start_date ? [{ text: p.start_date }] : []),
              ...(!(p.client ?? '').trim() ? [{ text: 'Client not stated', muted: true }] : []),
            ]}
            status={c.status}
            statusLabel={c.label}
            open={openKey === p.key}
            onToggle={() => onToggle(p.key)}
            actions={
              <button
                type="button"
                aria-label={`Remove ${p.name || `project ${i + 1}`}`}
                disabled={disabled}
                onClick={() => onRemove(p.key)}
                className="inline-flex min-h-9 items-center gap-1 rounded-ctl px-2 type-caption font-semibold text-alert hover:bg-alert-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal disabled:opacity-50"
              >
                <TrashIcon className="size-4" aria-hidden="true" />
                Remove
              </button>
            }
          >
            <label className="space-y-1">
              <span className={label}>Project name <span className="font-normal text-ink-muted">required</span></span>
              <input
                className={field}
                disabled={disabled}
                value={p.name ?? ''}
                placeholder="e.g. NSRP Refinery — Utilities Package"
                onChange={(e) => onChange(p.key, { name: e.target.value })}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className={label}>Client <span className="font-normal text-ink-muted">who it was for</span></span>
                <input
                  className={field}
                  disabled={disabled}
                  value={p.client ?? ''}
                  placeholder="e.g. ADNOC"
                  onChange={(e) => onChange(p.key, { client: e.target.value })}
                />
                <span className="field-hint">The customer the project served — not your employer.</span>
              </label>

              <label className="space-y-1">
                <span className={label}>Main contractor <span className="font-normal text-ink-muted">optional</span></span>
                <input
                  className={field}
                  disabled={disabled}
                  value={p.main_contractor ?? ''}
                  placeholder="e.g. PEC Ltd"
                  onChange={(e) => onChange(p.key, { main_contractor: e.target.value })}
                />
              </label>
            </div>

            <label className="space-y-1">
              <span className={label}>Your role on this project <span className="font-normal text-ink-muted">optional</span></span>
              <input
                className={field}
                disabled={disabled}
                value={p.project_role ?? ''}
                placeholder="e.g. I&C Commissioning Engineer"
                onChange={(e) => onChange(p.key, { project_role: e.target.value })}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className={label}>Start</span>
                <input
                  className={field}
                  disabled={disabled}
                  value={p.start_date ?? ''}
                  placeholder="YYYY, YYYY-MM or YYYY-MM-DD"
                  onChange={(e) => onChange(p.key, { start_date: e.target.value || null, start_date_precision: undefined })}
                />
              </label>
              <label className="space-y-1">
                <span className={label}>End</span>
                <input
                  className={field}
                  disabled={disabled}
                  value={p.end_date ?? ''}
                  placeholder="Leave blank if ongoing"
                  onChange={(e) => onChange(p.key, { end_date: e.target.value || null, end_date_precision: undefined })}
                />
              </label>
            </div>

            <label className="space-y-1">
              <span className={label}>What the project covered <span className="font-normal text-ink-muted">the job itself</span></span>
              <textarea
                className={field}
                rows={3}
                disabled={disabled}
                value={p.scope ?? ''}
                placeholder="e.g. Two gas trains, utilities and interconnecting pipework"
                onChange={(e) => onChange(p.key, { scope: e.target.value })}
              />
            </label>

            <label className="space-y-1">
              <span className={label}>What you personally did <span className="font-normal text-ink-muted">your part</span></span>
              <textarea
                className={field}
                rows={3}
                disabled={disabled}
                value={p.responsibilities ?? ''}
                placeholder="e.g. Loop checking, calibration and DCS commissioning"
                onChange={(e) => onChange(p.key, { responsibilities: e.target.value })}
              />
              <span className="field-hint">
                The project scope is often wider than your own work. Keep them apart so your resume
                claims only what you did.
              </span>
            </label>

            {(['location', 'industry', 'project_type', 'technologies', 'equipment', 'achievements'] as const).map(name => (
              <label key={name} className="space-y-1">
                <span className={label}>{name.replace('_', ' ')}{['technologies','equipment','achievements'].includes(name) ? ' (one per line)' : ''}</span>
                <textarea className={field} rows={2} disabled={disabled} value={p[name]} onChange={event => onChange(p.key, { [name]: event.target.value })} />
              </label>
            ))}

            {/* Employment association. "Not linked" is a real answer — the source
                often does not establish which job a project belonged to, and
                guessing one is what the assignment forbids. */}
            <label className="space-y-1">
              <span className={label}>Which job was this part of? <span className="font-normal text-ink-muted">optional</span></span>
              <select
                className={field}
                disabled={disabled}
                value={p.work_experience_id ?? ''}
                onChange={(e) => {
                  const v = e.target.value
                  if (!v) return onChange(p.key, { work_experience_id: null })
                  onChange(p.key, { work_experience_id: v })
                }}
              >
                <option value="">Not linked to a job</option>
                {jobs.map((j) => (
                  <option key={j.key} value={j.key}>
                    {(j.role || 'Role').trim()} — {(j.company || 'Employer').trim()}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                Leave as &ldquo;Not linked&rdquo; unless your resume shows which job this project belonged to.
              </span>
            </label>
          </ProfileRecord>
        )
      })}

      <button
        type="button"
        disabled={disabled}
        onClick={onAdd}
        className="min-h-11 self-start rounded-ctl border border-dashed border-line-strong px-4 type-helper font-semibold text-teal hover:bg-teal-soft/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal disabled:opacity-50"
      >
        + Add a project
      </button>
    </div>
  )
}
