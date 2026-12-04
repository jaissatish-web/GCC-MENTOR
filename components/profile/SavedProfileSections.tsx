import { BuildingOffice2Icon, ChevronDownIcon, CubeTransparentIcon, TagIcon } from '@heroicons/react/24/outline'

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
