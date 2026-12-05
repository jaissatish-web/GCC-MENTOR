import type { CareerProfileFull, ProfileWorkExperience } from '@/types/careerProfile'
import type { OptimizationLevel } from '@/types/package'

export const APPLICATION_NOTES_MAX = 1500
export const APPLICATION_NOTES_LINES = 8
export const APPLICATION_NOTES_EXAMPLES = [
  'Add "Calibrated pressure transmitters" to my role at Meridian Process Services',
  'Remove "Prepared daily meeting notes" from my role at Meridian Process Services',
  'Correct employer "Meridan Process Services" to "Meridian Process Services"',
] as const

type Action = 'add' | 'remove' | 'keep' | 'prioritize' | 'exclude-new'
type RoleEdit = { action: Action; value: string; description?: boolean }
type NotePlan = {
  count: number
  roles: Map<string, RoleEdit[]>
  projects: Map<string, string[]>
  companies: Map<string, string>
  omitSkills: Set<string>
}

const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, ' ').trim()
const spelling = (s: string) => key(s).replace(/ /g, '')
const unquote = (s: string) => s.trim().replace(/^(?:"(.*)"|'(.*)'|“(.*)”|‘(.*)’)$/u, (_, a, b, c, d) => a ?? b ?? c ?? d).trim()
const safeLine = (s: string) => s.length <= 320 && /[\p{L}\p{N}]/u.test(s) && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s)
const distinct = <T>(values: T[]) => [...new Set(values)]
const scoped = (s: string) => unquote(s.replace(/^(?:my |the )?(?:role|job|experience|project) (?:at |with |on |for |under )?/iu, ''))

function findRole(roles: ProfileWorkExperience[], anchor: string) {
  const k = key(scoped(anchor))
  if (!k) return null
  const hits = roles.filter(x => [x.company, x.role, `${x.role} at ${x.company}`, `${x.role} at ${x.company} ${x.start_date?.slice(0, 4) ?? ''}`].some(v => key(v) === k))
  return hits.length === 1 ? hits[0] : null
}

function closeSpelling(before: string, after: string) {
  const a = spelling(before), b = spelling(after)
  if (a === b) return true
  if (Math.min(a.length, b.length) < 5 || (a.match(/\d+/gu) ?? []).join(' ') !== (b.match(/\d+/gu) ?? []).join(' ')) return false
  let costs = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) next.push(Math.min(costs[j + 1] + 1, next[j] + 1, costs[j] + (a[i] === b[j] ? 0 : 1)))
    costs = next
  }
  return costs[b.length] <= 1
}

export function validateNotesInput(value: unknown): { value: string } | { error: string } {
  if (value === undefined) return { value: '' }
  if (typeof value !== 'string' || value.length > APPLICATION_NOTES_MAX) return { error: `Keep your résumé instructions under ${APPLICATION_NOTES_MAX} characters.` }
  if (value.split(/\r?\n/u).filter(x => x.trim()).length > APPLICATION_NOTES_LINES) return { error: `Use at most ${APPLICATION_NOTES_LINES} instructions, one per line.` }
  return { value: value.trim() }
}

export function planApplicationNotes(input: string, profile: CareerProfileFull, level: OptimizationLevel): { plan: NotePlan } | { error: string } {
  const parsed = validateNotesInput(input)
  if ('error' in parsed) return parsed
  const plan: NotePlan = { count: 0, roles: new Map(), projects: new Map(), companies: new Map(), omitSkills: new Set() }
  const lines = parsed.value.split(/\r?\n/u).map(x => x.trim().replace(/^(?:[-•]|\d+[.)])\s+/u, '').replace(/^please\s+/iu, '')).filter(Boolean)
  const fail = (n: number, reason: string) => ({ error: `Instruction ${n + 1}: ${reason}` })
  for (const [n, rawLine] of lines.entries()) {
    const lead = /^(?:in|for|at|under)\s+(.+?),\s+(.+)$/iu.exec(rawLine)
    const line = lead ? `${lead[2]} at ${lead[1]}` : rawLine
    if (/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(line)) return fail(n, 'Use plain text with one instruction per line.')
    const employer = /^(?:correct|fix|rename) (?:the )?(?:employer|company)(?: name)?\s+(.+?)\s+to\s+(.+)$/iu.exec(line)
    if (employer) {
      const before = unquote(employer[1]), after = unquote(employer[2])
      const hits = profile.work_experience.filter(x => key(x.company) === key(before))
      if (!hits.length || !safeLine(after) || after.length > 100 || !closeSpelling(before, after)) {
        return fail(n, 'Use the saved employer name and a spelling correction only. For a different employer, update your Career Profile first.')
      }
      for (const r of hits) {
        if (plan.companies.has(r.id) && plan.companies.get(r.id) !== after) return fail(n, 'This employer has two different corrections.')
        plan.companies.set(r.id, after)
      }
      plan.count++
      continue
    }

    const skill = /^(?:remove|omit|exclude|skip|do not include|don.t include) (?:the )?skill\s+(.+)$/iu.exec(line)
    if (skill) {
      const term = key(unquote(skill[1]))
      if (!term || !safeLine(unquote(skill[1]))) return fail(n, 'Write the exact skill name to leave out of the Skills list.')
      plan.omitSkills.add(term)
      plan.count++
      continue
    }
    // Quoting the résumé text allows words such as "at" within the bullet.
    const command = /^(add|include|remove|omit|exclude|skip|do not add|don.t add|do not include|don.t include|keep|prioriti[sz]e|highlight|emphasize|emphasise)\s+(?:the (?:bullet|duty|point)\s+)?("[^"]*"|'[^']*'|“[^”]*”|‘[^’]*’|.+?)\s+(to|from|at|under|for|in)\s+(.+)$/iu.exec(line)
    if (!command) return fail(n, 'Name the edit and the saved role or project. Use an example below, with one instruction per line.')
    const verb = command[1].toLowerCase(), value = unquote(command[2]), anchor = command[4]
    const action: Action = /^(?:do not|don.t) (?:add|include)$/u.test(verb) ? 'exclude-new' : /^(add|include)$/u.test(verb) ? 'add' : verb === 'keep' ? 'keep' : /^(prioriti[sz]e|highlight|emphasi[sz]e)$/u.test(verb) ? 'prioritize' : 'remove'
    if (!safeLine(value)) return fail(n, 'Enter one specific résumé line, up to 320 characters.')
    if (action === 'add' && level === 'easy') return fail(n, 'Easy uses only saved facts. To add a new duty, choose Moderate or Hard.')
    if (/^(?:(?:my|the)\s+)?project\b/iu.test(anchor)) {
      if (action !== 'add') return fail(n, 'Project notes currently support adding a specific responsibility. Use the résumé editor for other project changes.')
      if (profile.field_visibility?.additional_information === false) return fail(n, 'Your project section is hidden. Show it in Career Profile to add a project note.')
      const hits = (profile.projects ?? []).filter(p => key(p.name) === key(scoped(anchor)))
      if (hits.length !== 1) return fail(n, 'Use the exact name of one saved project.')
      if (profile.additional_information?.some(entry => entry.show_on_resume === false && (entry.id === hits[0].id || (/^projects?$/iu.test(entry.category_name?.trim() ?? '') && key(entry.label) === key(hits[0].name))))) {
        return fail(n, 'This project is hidden from the résumé. Show it before adding a responsibility.')
      }
      const project = hits[0], previous = plan.projects.get(project.id) ?? []
      if (!previous.some(v => key(v) === key(value))) plan.projects.set(project.id, [...previous, value])
      plan.count++
      continue
    }
    const role = findRole(profile.work_experience, anchor)
    if (!role) return fail(n, 'Name one saved role or employer exactly. If you worked there twice, use “Job Title at Employer 2022” with the start year.')
    const highlights = (role.highlights ?? []).filter(Boolean)
    const descriptions = (role.description ?? '').split(/\r?\n/u).map(s => s.trim()).filter(Boolean)
    const matches = distinct([...highlights, ...descriptions].filter(x => key(x) === key(value)))
    if (action !== 'add' && action !== 'exclude-new' && matches.length !== 1) {
      return fail(n, 'Paste the exact saved bullet or responsibility so the correct line is changed.')
    }
    const exact = matches[0] ?? value
    const previous = plan.roles.get(role.id) ?? []
    const conflicts = previous.some(x => key(x.value) === key(exact) && x.action !== action && (x.action === 'remove' || action === 'remove' || x.action === 'exclude-new' && action === 'add' || x.action === 'add' && action === 'exclude-new'))
    if (conflicts) return fail(n, 'These instructions ask to both remove and retain the same line.')
    if (!previous.some(x => key(x.value) === key(exact) && x.action === action)) plan.roles.set(role.id, [...previous, { action, value: exact, description: descriptions.some(x => key(x) === key(exact)) }])
    plan.count++
  }
  return { plan }
}

export function excludesNewRolePoint(plan: NotePlan, id: string, text: string) {
  const haystack = ` ${key(text)} `
  return plan.roles.get(id)?.some(edit => (edit.action === 'remove' || edit.action === 'exclude-new') && haystack.includes(` ${key(edit.value)} `)) ?? false
}

export function omitInstructionSkill(plan: NotePlan, name: string) {
  return plan.omitSkills.has(key(name))
}

export function projectInstructionResponsibilities(plan: NotePlan, id: string, prior: string | null) {
  const original = (prior ?? '').split(/\r?\n/u).map(x => x.trim()).filter(Boolean)
  const added = (plan.projects.get(id) ?? []).filter(v => !original.some(x => key(x) === key(v)))
  return added.length ? [...original, ...added].join('\n') : prior
}

export function applyRoleInstructions(plan: NotePlan, role: ProfileWorkExperience) {
  const edits = plan.roles.get(role.id)
  if (!edits?.length) return null
  const removed = new Set(edits.filter(e => e.action === 'remove' || (e.action === 'prioritize' && e.description)).map(e => key(e.value)))
  const original = (role.highlights ?? []).filter(x => !removed.has(key(x)))
  const rest = edits.filter(e => e.action === 'add').map(e => e.value)
  const first = distinct(edits.filter(e => e.action === 'prioritize').map(e => e.value))
  const description = (role.description ?? '').split(/\r?\n/u).filter(x => !removed.has(key(x))).join('\n').trim() || null
  return {
    bullets: [...first, ...original.filter(x => !first.some(y => key(x) === key(y))), ...rest.filter(x => ![...first, ...original, ...(description ?? '').split('\n')].some(y => key(x) === key(y)))],
    description,
  }
}
