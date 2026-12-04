import { BuildingOffice2Icon, ChevronDownIcon, CubeTransparentIcon, EnvelopeIcon, GlobeAltIcon, IdentificationIcon, LanguageIcon, PhoneIcon, TagIcon, TrophyIcon, ViewColumnsIcon } from '@heroicons/react/24/outline'

type Project = {
  key: string
  name: string
  client: string
  main_contractor: string
  project_role: string
  location: string
  industry: string
  project_type: string
  start_date: string | null
  end_date: string | null
  scope: string
  responsibilities: string
  technologies: string
  equipment: string
  achievements: string
}

export function SavedProjects({ projects }: { projects: readonly Project[] }) {
  return (
    <ul className="profile-project-list" aria-label="Saved projects">
      {projects.map(project => {
        const dates = project.start_date && project.end_date
          ? `${project.start_date} to ${project.end_date}`
          : project.start_date ? `From ${project.start_date}` : project.end_date ? `Until ${project.end_date}` : ''
        const metadata = [
          ['Client', project.client], ['Role', project.project_role], ['Location', project.location],
          ['Dates', dates], ['Main contractor', project.main_contractor], ['Industry', project.industry],
        ].filter(([, value]) => value.trim())
        const details = [
          ['Scope', project.scope], ['Responsibilities', project.responsibilities], ['Technologies', project.technologies],
          ['Equipment', project.equipment], ['Achievements', project.achievements],
        ].filter(([, value]) => value.trim())
        return <li key={project.key} className="profile-project-card">
          <header className="profile-project-heading">
            <span className="profile-section-icon"><BuildingOffice2Icon className="size-5" aria-hidden="true" /></span>
            <div className="min-w-0"><h4>{project.name.trim() || 'Untitled project'}</h4>
              {project.project_type.trim() ? <span className="type-caption">{project.project_type}</span> : null}
            </div>
          </header>
          {metadata.length ? <dl className="profile-project-meta" aria-label="Project facts">
            {metadata.map(([label, value]) => <div key={label}><dt className="type-caption">{label}</dt><dd className="type-helper">{value}</dd></div>)}
          </dl> : null}
          {details.length ? <details className="profile-project-details">
            <summary>Project details<ChevronDownIcon aria-hidden="true" className="size-4" /></summary>
            <dl>{details.map(([label, value]) => <div key={label}><dt className="type-label">{label}</dt><dd className="whitespace-pre-wrap type-body">{value}</dd></div>)}</dl>
          </details> : null}
        </li>
      })}
    </ul>
  )
}

export function SavedSkills({ skills, sources }: {
  skills: readonly { key: string; name: string }[]
  sources: readonly { key: string; category_name?: string | null; label: string; value: string; level?: string | null }[]
}) {
  const groups = new Map<string, typeof sources[number][]>()
  for (const row of sources) {
    const heading = row.category_name?.trim() || 'Tools and systems'
    groups.set(heading, [...(groups.get(heading) ?? []), row])
  }
  return <div className="profile-keyword-panel" data-profile-keywords>
    {skills.length ? <div className="profile-keyword-group">
      <h4><TagIcon aria-hidden="true" className="size-4" />Skills</h4>
      <ul>{skills.map(row => <li key={row.key} className="profile-keyword-chip">{row.name.trim()}</li>)}</ul>
    </div> : null}
    {[...groups.entries()].map(([heading, rows]) => <div key={heading} className="profile-keyword-group" data-technical-group>
      <h4><CubeTransparentIcon aria-hidden="true" className="size-4" />{heading}</h4>
      <ul>{rows.map(row => {
        const compact = row.value.trim().length <= 75 && !row.value.trim().includes('\n')
        const caption = [row.label.trim(), row.level?.trim()].filter(Boolean).join(' · ')
        return compact ? <li key={row.key} className="profile-keyword-chip">{caption ? `${caption}: ` : ''}{row.value.trim()}</li>
          : <li key={row.key} className="profile-keyword-note"><span className="type-label">{caption || 'Details'}</span><p className="whitespace-pre-wrap type-helper">{row.value}</p></li>
      })}</ul>
    </div>)}
  </div>
}

type AdditionalRecord = {
  key: string
  category_name?: string | null
  label: string
  value: string
  level?: string | null
}

const cleanKey = (value: string) => value.trim().toLowerCase()
const isLongNote = (value: string) => value.length > 210 || /\r?\n/.test(value)

/** Group only by the recorded heading; never rewrite or extract claims from a note. */
export function SavedAdditionalDetails({ rows }: { rows: readonly AdditionalRecord[] }) {
  const groups = new Map<string, { heading: string; rows: AdditionalRecord[] }>()
  for (const row of rows) {
    if (![row.label, row.level, row.value].some(value => value?.trim())) continue
    const heading = row.category_name?.trim() || 'Additional information'
    const key = cleanKey(heading)
    const group = groups.get(key) ?? { heading, rows: [] }
    group.rows.push(row)
    groups.set(key, group)
  }
  if (!groups.size) return <SavedProfileEmpty hint="Add languages, achievements or other relevant details." />
  return <div className="profile-extra-grid" data-saved-additional-details>
    {[...groups.entries()].map(([key, group]) => {
      const language = /\blanguages?\b/.test(key)
      const achievement = /\bachievements?\b|\bmetrics\b/.test(key)
      const Icon = language ? LanguageIcon : achievement ? TrophyIcon : ViewColumnsIcon
      const wide = group.rows.some(row => isLongNote(row.value.trim()))
      return <div className="profile-extra-card" data-tone={language ? 'violet' : achievement ? 'gold' : 'teal'}
        data-wide={wide || undefined} key={key}>
        <h4 className="profile-extra-title"><span className="profile-extra-icon"><Icon className="size-4" aria-hidden="true" /></span>{key === 'additional information' ? 'Other details' : group.heading}</h4>
        <ul className="profile-extra-rows">
          {group.rows.map(row => {
            const value = row.value.trim(), level = row.level?.trim()
            const label = cleanKey(row.label) === key && (value || level) ? '' : row.label.trim()
            const long = isLongNote(value)
            return <li key={row.key}>
              {label || level ? <div className="profile-extra-row-heading">
                {label ? <span className="profile-extra-label">{label}</span> : null}
                {language && !label && value && !long ? <span className="profile-extra-label">{value}</span> : null}
                {level ? <span className="profile-extra-level">{level}</span> : null}
              </div> : null}
              {long ? <details className="profile-extra-note">
                <summary><span>Full details<span className="sr-only"> for {label || group.heading}</span></span><ChevronDownIcon className="size-4" aria-hidden="true" /></summary>
                <p>{row.value}</p>
              </details> : value && !(language && !label && level) ? <p className={language && !label ? 'profile-extra-label' : 'profile-extra-value'}>{value}</p> : null}
            </li>
          })}
        </ul>
      </div>
    })}
  </div>
}

const contactIcons = { email: EnvelopeIcon, phone: PhoneIcon, whatsapp: PhoneIcon, linkedin: GlobeAltIcon }
export function SavedContactDetails({ email, phone, whatsapp, linkedin }: { email: string; phone: string; whatsapp: string; linkedin: string }) {
  const entries = [
    { id: 'email', label: 'Email', value: email },
    { id: 'phone', label: phone && phone.trim() === whatsapp.trim() ? 'Phone & WhatsApp' : 'Phone', value: phone },
    { id: 'whatsapp', label: 'WhatsApp', value: whatsapp.trim() === phone.trim() ? '' : whatsapp },
    { id: 'linkedin', label: 'LinkedIn', value: linkedin },
  ] as const
  const populated = entries.filter(entry => entry.value.trim())
  return populated.length ? <dl className="profile-extra-facts" data-saved-contact-details data-tone="blue">
    {populated.map(({ id, label, value }) => {
      const Icon = contactIcons[id]
      return <div key={id}>
        <dt><span className="profile-extra-icon"><Icon className="size-4" aria-hidden="true" /></span>{label}</dt><dd>{value}</dd>
      </div>
    })}
  </dl> : <SavedProfileEmpty hint="Add the contact details you want to keep on your profile." />
}

export function SavedProfileFacts({ facts, tone, emptyHint }: {
  facts: ReadonlyArray<{ label: string; value: string }>
  tone: 'gold' | 'teal'
  emptyHint: string
}) {
  const filled = facts.filter(fact => fact.value.trim())
  return filled.length ? <dl className="profile-extra-facts" data-tone={tone}>
    {filled.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl> : <SavedProfileEmpty hint={emptyHint} tone={tone} />
}

function SavedProfileEmpty({ hint, tone = 'blue' }: { hint: string; tone?: 'blue' | 'gold' | 'teal' }) {
  return <div className="profile-extra-empty" data-tone={tone}>
    <span className="profile-extra-icon"><IdentificationIcon className="size-4" aria-hidden="true" /></span>
    <div><p>Nothing added yet</p><p>{hint}</p></div>
  </div>
}
