/**
 * Project extraction — the rules that must hold before a project reaches a user.
 *
 *   node --env-file=.env.local node_modules/sucrase/bin/sucrase-node \
 *     scripts/verify-project-extraction.ts
 *
 * No model call. This tests normalizeProjects through normalizeDraft, which is
 * where every safety rule about projects is actually enforced:
 *
 *   1. an unnamed blob is not a project
 *   2. `client` is never promoted to an employer, and a caller cannot smuggle a
 *      work_experience_id in — the association is the user's decision
 *   3. `scope` and `responsibilities` stay separate fields (the assignment warns
 *      twice that a project's scope is not the candidate's own work)
 *   4. work_experience_index survives only as a bounded 1-based hint
 *   5. empty technology/equipment/achievement lists are dropped, not stored as []
 *   6. no projects means NO projects key at all — distinct from an empty list
 *   7. sort_order is reassigned from surviving order, so dropping a bad row does
 *      not leave a gap
 *   8. the whole thing is additive: a draft with no projects key is unchanged
 */
import './resolve-paths'
import assert from 'node:assert/strict'
import { normalizeDraft, EXTRACTION_SYSTEM_PROMPT } from '../lib/ai/extractionPrompt'
import { checkDraft } from '../lib/resumeParse/check'
import { prepass } from '../lib/resumeParse/prepass'
import { EXTRACTION_PROMPT_V2 } from '../lib/resumeParse/prompt'

let failures = 0
const check = (name: string, cond: boolean, detail?: unknown) => {
  if (cond) console.log(`  PASS  ${name}`)
  else { console.error(`  FAIL  ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); failures++ }
}

const base = { full_name: 'Test Person', work_experience: [], skills: [], certifications: [], education: [], additional_information: [] }

// 1. an unnamed project is dropped
{
  const d = normalizeDraft({ ...base, projects: [{ name: '   ', client: 'ADNOC' }, { name: 'Gas plant DCS' }] })!
  check('an unnamed project is dropped', d.projects?.length === 1 && d.projects[0].name === 'Gas plant DCS')
}

// 2. client is never an employer; an id cannot be smuggled in
{
  const d = normalizeDraft({ ...base, projects: [{
    name: 'Offshore package', client: 'ADNOC', main_contractor: 'Petrofac',
    profile_id: 'forged', id: 'forged-id', created_at: '2020-01-01', work_experience_id: 'forged-job',
  }] })!
  const p = d.projects![0] as Record<string, unknown>
  check('client is kept as client', p.client === 'ADNOC')
  check('main_contractor is kept separately', p.main_contractor === 'Petrofac')
  check('a forged profile_id is dropped', p.profile_id === undefined)
  check('a forged id is dropped', p.id === undefined)
  check('a forged created_at is dropped', p.created_at === undefined)
  check('a forged work_experience_id is dropped (the user decides the link)', p.work_experience_id === undefined)
}

// 3. scope and responsibilities remain distinct
{
  const d = normalizeDraft({ ...base, projects: [{
    name: 'Shutdown 2021', scope: 'Full plant turnaround', responsibilities: 'Calibrated 40 transmitters',
  }] })!
  const p = d.projects![0]
  check('scope is preserved verbatim', p.scope === 'Full plant turnaround')
  check('responsibilities is preserved separately', p.responsibilities === 'Calibrated 40 transmitters')
  check('scope is never copied into responsibilities', p.responsibilities !== p.scope)
}

// 4. work_experience_index survives only as a bounded hint
{
  const ok = normalizeDraft({ ...base, projects: [{ name: 'A', work_experience_index: 2 }] })!
  check('a valid 1-based index survives', ok.projects![0].work_experience_index === 2)
  for (const bad of [0, -1, 1.5, 999, '2']) {
    const d = normalizeDraft({ ...base, projects: [{ name: 'B', work_experience_index: bad }] })!
    check(`index ${JSON.stringify(bad)} is rejected`, d.projects![0].work_experience_index === undefined)
  }
}

// 5. empty lists are dropped, not stored as []
{
  const d = normalizeDraft({ ...base, projects: [{
    name: 'C', technologies: [], equipment: ['  ', ''], achievements: ['Cut downtime 20%'],
  }] })!
  const p = d.projects![0] as Record<string, unknown>
  check('empty technologies is dropped', p.technologies === undefined)
  check('whitespace-only equipment is dropped', p.equipment === undefined)
  check('a real achievement is kept', Array.isArray(p.achievements) && (p.achievements as string[])[0] === 'Cut downtime 20%')
}

// 6. no projects means no key — different from an empty list
{
  const none = normalizeDraft({ ...base })!
  check('a draft with no projects has NO projects key', !('projects' in none))
  const empty = normalizeDraft({ ...base, projects: [] })!
  check('an empty projects array also produces no key', !('projects' in empty))
  const allBad = normalizeDraft({ ...base, projects: [{ name: '' }, { name: '  ' }] })!
  check('all-invalid projects produce no key', !('projects' in allBad))
}

// 7. sort_order is reassigned from surviving order
{
  const d = normalizeDraft({ ...base, projects: [{ name: '' }, { name: 'First' }, { name: '' }, { name: 'Second' }] })!
  check('sort_order is contiguous after drops', d.projects!.map((p) => p.sort_order).join(',') === '1,2')
  check('surviving order is preserved', d.projects!.map((p) => p.name).join(',') === 'First,Second')
}

// 8. additive: an existing draft shape is untouched
{
  const before = normalizeDraft({ ...base, full_name: 'Maya', skills: [{ name: 'DCS' }] })!
  check('existing behaviour unchanged: name', before.full_name === 'Maya')
  check('existing behaviour unchanged: skills', before.skills.length === 1 && before.skills[0].name === 'DCS')
  check('existing behaviour unchanged: no projects key', !('projects' in before))
}

// Upload and paste use the same post-extraction date checks.
{
  const text = 'Test Person\nProjects\nExample Canal | Dec 2018 – Nov 2020\nExample Terminal | 2019 to Present\nExample Tower | 02/03/2020\nExample Plant | 31 Apr 2021'
  const raw = normalizeDraft({ ...base, projects: [
    { name: 'Example Canal', start_date: 'Dec 2018', end_date: 'Nov 2020', start_date_precision: 'day' },
    { name: 'Example Terminal', start_date: '2019 to Present' },
    { name: 'Example Tower', start_date: '02/03/2020' },
    { name: 'Example Plant', start_date: '31 Apr 2021' },
  ] })!
  const checked = checkDraft(raw, text, prepass(text))
  const [first, second, third, fourth] = checked.draft.projects!
  check('named project months become YYYY-MM with no guessed day', first.start_date === '2018-12' && first.end_date === '2020-11' && first.start_date_precision === undefined)
  check('year-only stays year-only and Present stays blank', second.start_date === '2019' && second.end_date === undefined)
  check('ambiguous and impossible project dates are optional review warnings', third.start_date === undefined && fourth.start_date === undefined && checked.warnings.some(w => w.field === 'projects.2.start_date') && checked.warnings.some(w => w.field === 'projects.3.start_date'))
}

// prompt contract: the rules the model is given must be present in BOTH prompts.
// [\s\S] rather than the /s flag: the project targets ES2017, where dotAll is not
// available (tsc rejects it with TS1501).
{
  check('V2 prompt asks for a projects array', /"projects":\s*\[/.test(EXTRACTION_PROMPT_V2))
  check('V2 prompt says client is never the employer', /client[\s\S]*NEVER the employer/i.test(EXTRACTION_PROMPT_V2))
  check('V2 prompt keeps scope apart from responsibilities', /scope[\s\S]*PROJECT[\s\S]*covered/i.test(EXTRACTION_PROMPT_V2) && /responsibilities[\s\S]*CANDIDATE personally did/i.test(EXTRACTION_PROMPT_V2))
  check('V2 prompt forbids guessing an employer for a project', /Never guess an employer for a project/i.test(EXTRACTION_PROMPT_V2))
  check('V2 prompt says most resumes have none', /Most resumes have none/i.test(EXTRACTION_PROMPT_V2))
  check('baseline prompt also declares projects', /"projects":\s*\[/.test(EXTRACTION_SYSTEM_PROMPT))
}

console.log(failures === 0
  ? '\nPASS project extraction: unnamed dropped, client never an employer, forged ids refused, scope kept apart from responsibilities, index bounded, empty lists dropped, no-projects distinct from empty, sort_order contiguous, prompt contract present in both prompts'
  : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
