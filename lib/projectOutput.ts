import { readPrecisionDate } from './profileDatePrecision'
import type { ProfileAdditionalInformation, ProfileProject } from '@/types/careerProfile'

/** Read-only projection shared by preparation prompts and document renderers. */
export function projectOutput(entries: ProfileAdditionalInformation[], projects: ProfileProject[] = []) {
  if (!projects.length) return entries
  const remaining = [...entries]
  const result = [...projects].sort((a, b) => a.sort_order - b.sort_order).map(project => {
    const index = remaining.findIndex(entry => entry.id === project.id || (
      /^projects?$/i.test(entry.category_name?.trim() ?? '') &&
      entry.label.trim().toLowerCase() === project.name.trim().toLowerCase()
    ))
    const previous = index < 0 ? undefined : remaining.splice(index, 1)[0]
    const facts = [
      ['Client', project.client], ['Main contractor', project.main_contractor],
      ['Role', project.project_role], ['Location', project.location], ['Industry', project.industry],
      ['Project type', project.project_type], ['Start', readPrecisionDate(project.start_date, project.start_date_precision)],
      ['End', readPrecisionDate(project.end_date, project.end_date_precision)], ['Scope', project.scope],
      ['Responsibilities', project.responsibilities], ['Technologies', project.technologies?.join(', ')],
      ['Equipment', project.equipment?.join(', ')], ['Achievements', project.achievements?.join('; ')],
    ]
    return { ...previous, id: project.id, profile_id: project.profile_id, created_at: project.created_at,
      category_name: previous?.category_name ?? 'Projects', label: project.name,
      value: facts.filter(([, value]) => value).map(([name, value]) => name + ': ' + value).join('\n'),
      sort_order: previous?.sort_order ?? entries.length + project.sort_order }
  })
  return [...remaining, ...result]
}
