/** Build and apply scoped résumé-only review choices. The client returns only
 * option IDs, optional text and explicit confirmation, never provenance. */
import type { CareerProfileFull } from '@/types/careerProfile'
import type { OptimizationLevel } from '@/types/package'
import { applyRoleInstructions, omitInstructionSkill, planApplicationNotes, projectInstructionResponsibilities } from './applicationNotes'
import { sha256 } from './analyze'
import { containsTermRaw } from './text'
import { positiveStatements } from './v3/claimChecks'
import type { AnalysisV3 } from './v3/engine'
import { exactExcerpt } from './v3/jobEvidenceMap'
import { dutySuggestions, resumeSkillSuggestions } from './v3/preselection'
import { isWorkStatusRequirement, operatorScope } from './v3/scopeEvidence'

export interface TailoringSuggestion {
  id: string
  level: OptimizationLevel
  action: 'replace' | 'add' | 'remove' | 'prioritize'
  section: 'experience' | 'skills' | 'summary'
  destination: string
  roleId?: string
  source: string | null
  text: string
  requirement: string | null
  requiresConfirmation: boolean
}
export interface TailoringReviewSelection { id: string; editedText?: string; confirmedNewFact?: boolean }
type BoundOption = TailoringSuggestion & { lineIndex?: number; skillId?: string }
export interface TailoringReviewPlan {
  choices: Array<{ option: TailoringSuggestion; text: string }>
  /** Materialized from the original saved lines, never another role. */
  experience: ReadonlyMap<string, string[]>
  summary: string | undefined
  skills: Array<{ id: string; term: string }>
  prioritizedSkills: readonly string[]
}

export const TAILORING_REVIEW_MAX = 60
const REVIEW_LEVELS: OptimizationLevel[] = ['easy','moderate','high']
const SCREENING = /\b(?:certifi\w*|licen[cs]\w*|accredit\w*|registra\w*|(?:bachelor|master)['’]?(?:s)?|degree|diploma|B\.?Tech|B\.E\.|validity|approve\w*|authori[sz]\w*|sign[- ]?off|PMP|CSWIP|(?:AWS )?CWI|NDT(?: Level [IVX1-4]+)?|ACLS|BLS|CPA|SCFHS|NEBOSH|OSHA\s*\d+|\d+\s*\+?\s*(?:years?|yrs?))\b/i
const NOT_A_CLAIM = /\b(?:no|not|never|without|observed|shadowed|training in|exposure to|planned to|seeking|didn['’]t|pending|not listed|requirement|qualification)\b/i
const PERSON_OR_AUTHORITY = /\b(?:led|lead(?:ership)?|manage\w*|own\w*|head of|supervis\w*|sign[- ]?off|govern\w*|approve\w*|budget\w*)\b/i
const ABSOLUTE = /\b(?:all|every|first|only|best|expert|independent(?:ly)?|senior|principal|sole(?:ly)?|successfully|certifi\w*|responsible for)\b/i
const SAFE_SAMPLE = /^(?:[\p{L}\p{N}][\p{L}\p{N} &'’.,/:+()#%–-]*)$/u
const clean = (s: string) => s.trim().replace(/[ \t]+/g, ' ')
const key = (s: string) => clean(s).normalize('NFKC').toLowerCase()
const safe = (s: string) => s.length >= 2 && s.length <= 320 && SAFE_SAMPLE.test(s) && !/[\p{Cc}\p{Cf}]/u.test(s)
const fixed = (s: string) => SCREENING.test(s) || isWorkStatusRequirement(s) || operatorScope(s) !== null
const newFactBlocked = (s: string) => fixed(s) || NOT_A_CLAIM.test(s) || PERSON_OR_AUTHORITY.test(s) || ABSOLUTE.test(s) || !safe(s) || /\d/.test(s) && !/^[\p{L}][\p{L}\p{N} .+/()-]{1,48}$/u.test(s)
// Advert labels tend to be noun phrases; some models instead copy a job's
// imperative. Only inflect the recorded verb, never substitute responsibility
// (e.g. "support" must not become "performed").
const DUTY_VERBS = {
  assist:'Assisted', calibrate:'Calibrated', carry:'Carried', check:'Checked', commission:'Commissioned',
  compile:'Compiled', complete:'Completed', conduct:'Conducted', configure:'Configured', coordinate:'Coordinated',
  document:'Documented', execute:'Executed', handle:'Handled', inspect:'Inspected', install:'Installed',
  maintain:'Maintained', monitor:'Monitored', operate:'Operated', participate:'Participated', perform:'Performed',
  prepare:'Prepared', reconcile:'Reconciled', record:'Recorded', report:'Reported', resolve:'Resolved',
  review:'Reviewed', support:'Supported', test:'Tested', track:'Tracked', troubleshoot:'Troubleshot',
  update:'Updated', use:'Used', validate:'Validated', verify:'Verified', witness:'Witnessed',
} as const
const dutyVerb = (word: string) => Object.prototype.hasOwnProperty.call(DUTY_VERBS,word.toLowerCase())
  ? DUTY_VERBS[word.toLowerCase() as keyof typeof DUTY_VERBS] : null
const IMPERATIVE = /^(\p{L}+)\s+(.+)$/u
const NON_CLAIM_PREFIX = /^(?:must|will|should|required to|responsible for|able to|ability to|capable of|expected to|assess|deliver|ensure|provide|design|develop|plan|train|promote|drive|guide|foster|implement)\b/i

function reviewedDutyWording(term: string): string | null {
  const exact = clean(term)
  if (newFactBlocked(exact) || exact.length>100 || exact.split(' ').length>9 || !/^[\p{L}\p{N}][\p{L}\p{N} &'’/()+-]*$/u.test(exact)) return null
  const [ , leading, rest ] = IMPERATIVE.exec(exact) ?? []
  const past = leading ? dutyVerb(leading) : null
  if (past && rest) {
    if ((/^carry$/i.test(leading) && !/^out\b/i.test(rest)) || (/^participate$/i.test(leading) && !/^(?:in|with)\b/i.test(rest))) return null
    const plain = rest.replace(/\([^()]*\)/g,'')
    if ([...plain.matchAll(/\b(?:and|then)\s+(\p{L}+)\b/giu)].some(match=>dutyVerb(match[1]) || NON_CLAIM_PREFIX.test(match[1]))) return null
    return withPeriod(past+' '+rest)
  }
  if (NON_CLAIM_PREFIX.test(exact)) return null
  if (/^experience (?:with|in)\s+/i.test(exact)) return withPeriod(head(exact))
  return withPeriod('Experience with '+exact)
}

function reviewedSkillLabel(term: string): string | null {
  const label = clean(term)
  const [ , leading ] = IMPERATIVE.exec(label) ?? []
  // "Use [tool]" can become a Skills label; executing, supporting or
  // witnessing work is a duty, not a naked claim of a skill.
  if (/^use\s+/i.test(label)) return label.replace(/^use\s+/i,'')
  if (NON_CLAIM_PREFIX.test(label) || (leading && dutyVerb(leading))) return null
  return label
}
const withPeriod = (s: string) => s.replace(/\.$/u,'') + '.'
const head = (s: string) => s[0].toUpperCase()+s.slice(1)
const expansions: ReadonlyArray<[RegExp, string, RegExp]> = [
  [/\bDCS\b/u, 'distributed control system (DCS)', /\b(?:commission\w*|configur\w*|instrument\w*|control (?:loops?|systems?)|process plants?|io modules?)\b/i],
  [/\bPLC\b/u, 'programmable logic controller (PLC)', /\b(?:programmed|commission\w*|ladder logic|control panels?|automat\w*)\b/i],
  [/\bEHR\b/u, 'electronic health records (EHR)', /\b(?:clinical|patients?|nursing|medication|ward|health records?|hospital|charting)\b/i],
  [/\bNCRs\b/u, 'nonconformance reports (NCRs)', /\b(?:quality|inspect\w*|weld\w*|fabricat\w*|iso|nonconform\w*|defects?)\b/i],
  [/\bNCR\b/u, 'nonconformance report (NCR)', /\b(?:quality|inspect\w*|weld\w*|fabricat\w*|iso|nonconform\w*|defects?)\b/i],
]
const actionWords: ReadonlyArray<[RegExp, string]> = [
  [/^(?:carried out|executed)\b/i, 'Performed'],
  [/^took part in\b/i, 'Participated in'],
  [/^helped with\b/i, 'Assisted with'],
]
function polish(source: string, level: OptimizationLevel) {
  const original = clean(source)
  if (!safe(original) || fixed(original) || NOT_A_CLAIM.test(original)) return null
  let text = original.replace(/^I (?=\p{L})/iu,'').replace(/ +([,.])/g,'$1')
  text = actionWords.reduce((current,[pattern,wording])=>current.replace(pattern,wording),text)
  // Expand only established acronyms, and only when the surrounding activity
  // supplies the technical context. Never lengthen every default (Easy) bullet.
  if (level !== 'easy' && /\b(?:install\w*|commission\w*|program\w*|configur\w*|operat\w*|chart\w*|document\w*|log\w*|clinical|patient|quality|test\w*|review\w*)\b/i.test(text)) {
    for (const [pattern, wording, activity] of expansions) {
      if (!activity.test(text) || key(text).includes(wording.split(' (')[0]) || !pattern.test(text)) continue
      text = text.replace(pattern, wording)
      break
    }
  }
  text = withPeriod(head(text))
  return text !== source && safe(text) ? text : null
}

type ReviewIdentity = { jobDescription?: string | null; targetTitle?: string }
function optionRows(profile: CareerProfileFull, analysis: AnalysisV3, typical: boolean, identity: ReviewIdentity): BoundOption[] {
  const roles = [...profile.work_experience].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id))
  const must = analysis.requirements.filter(r=>r.group==='A' && !r.scopeReview && !fixed(r.term))
  const duties = !typical ? dutySuggestions(analysis, roles.map(role=>role.id)) : []
  const skills = !typical ? resumeSkillSuggestions(analysis) : []
  // A stale option for a different advert/analysis does not inherit consent.
  const context = sha256(JSON.stringify([profile.id, typical, identity.jobDescription??null, identity.targetTitle??null, analysis.requirements.map(r=>[r.term,r.advertQuote,r.location,r.group,r.quote])]))
  const output: BoundOption[] = []
  for (const level of REVIEW_LEVELS) {
    const current: BoundOption[] = []
    const add = (data: Omit<BoundOption, 'id'|'level'>) => {
      if (current.some(row=>row.section===data.section && row.roleId===data.roleId && key(row.text)===key(data.text) && row.action===data.action)) return
      const id = 'review:' + sha256(JSON.stringify([context,level,data]))
      current.push({ ...data, id, level })
    }
    // Cap candidates per section, not across roles before sorting. More
    // involved modes admit more prioritized saved lines and confirmed duties.
    const roleLimit = level === 'easy' ? 5 : level === 'moderate' ? 8 : 10
    const records = roles.flatMap(role => {
      const bullets = role.highlights ?? []
      return bullets.map((source,lineIndex) => ({
        role, source, lineIndex,
        requirement: must.find(r=>(r.location===role.id || r.location==='summary') && containsTermRaw(positiveStatements(source),r.term))?.term ?? null,
      }))
    }).sort((x,y)=>Number(Boolean(y.requirement))-Number(Boolean(x.requirement)))
    for (const x of records) {
      const text = polish(x.source,level)
      if (!text) continue
      add({ action:'replace', section:'experience', roleId:x.role.id, lineIndex:x.lineIndex,
        destination:[x.role.role,x.role.company].filter(Boolean).join(' · '), source:x.source, text,
        requirement:x.requirement, requiresConfirmation:false })
      if (current.length >= roleLimit) break
    }
    const summarySource = profile.professional_summary ?? ''
    const summary = polish(summarySource,level)
    if (summary) add({action:'replace',section:'summary',destination:'Professional summary',source:summarySource,text:summary,requirement:null,requiresConfirmation:false})
    const orderedSkills = [...profile.skills].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id))
    const firstMatch = orderedSkills.findIndex(skill=>safe(skill.name) && !fixed(skill.name) && !NOT_A_CLAIM.test(skill.name) &&
      must.some(row=>['skill','tool','equipment','domain','standard'].includes(row.kind) && key(skill.name)===key(row.term)))
    if (firstMatch>0) {
      const wanted=orderedSkills[firstMatch]
      add({action:'prioritize',section:'skills',destination:'Skills',source:wanted.name,text:wanted.name,skillId:wanted.id,requirement:wanted.name,requiresConfirmation:false})
    }
    if (level !== 'easy') {
      const priorityRoles = new Set<string>()
      for (const row of records) {
        if (!row.requirement || !row.lineIndex || priorityRoles.has(row.role.id) || !safe(row.source) || fixed(row.source) || NOT_A_CLAIM.test(row.source)) continue
        add({action:'prioritize',section:'experience',roleId:row.role.id,lineIndex:row.lineIndex,destination:[row.role.role,row.role.company].filter(Boolean).join(' · '),
          source:row.source,text:row.source,requirement:row.requirement,requiresConfirmation:false})
        priorityRoles.add(row.role.id)
        if (priorityRoles.size >= (level==='high'?6:4)) break
      }
    }
    if (level !== 'easy' && !typical) {
      const trimLimit = level==='high' ? 4 : 2
      for (const role of roles) {
        const lines = role.highlights ?? []
        if (lines.length < 3 || !records.some(r=>r.role.id===role.id && r.requirement)) continue
        const lineIndex = lines.findLastIndex(line=>safe(line) && line.length>=20 && !/\d|\b(?:safety|incident)\b/i.test(line) &&
          !fixed(line) && !NOT_A_CLAIM.test(line) && !must.some(r=>containsTermRaw(line,r.term)))
        if (lineIndex<0 || current.some(row=>row.roleId===role.id && row.lineIndex===lineIndex)) continue
        add({ action:'remove',section:'experience',roleId:role.id,lineIndex,destination:[role.role,role.company].filter(Boolean).join(' · '),
          source:lines[lineIndex],text:lines[lineIndex],requirement:null,requiresConfirmation:false })
        if (current.filter(row=>row.action==='remove').length>=trimLimit) break
      }
      for (const duty of duties.filter(row=>row.levels.includes(level)).slice(0,6)) {
        const role = roles.find(item=>item.id===duty.block)
        const wording = reviewedDutyWording(duty.term)
        if (!role || !wording || newFactBlocked(duty.term)) continue
        const candidate = positiveStatements([role.description,...(role.highlights??[])].filter(Boolean).join('\n'))
        const quote = exactExcerpt(candidate,duty.quote)
        if (!quote || NOT_A_CLAIM.test(quote) || (role.highlights??[]).some(line=>containsTermRaw(positiveStatements(line),duty.term))) continue
        add({ action:'add',section:'experience',roleId:role.id,destination:[role.role,role.company].filter(Boolean).join(' · '),
          source:quote,text:wording,requirement:duty.term,requiresConfirmation:true })
      }
      for (const item of skills.filter(row=>level==='high'||row.importance==='must').slice(0,10)) {
        const label = reviewedSkillLabel(item.term)
        if (!label || newFactBlocked(item.term) || newFactBlocked(label) || profile.skills.some(skill=>key(skill.name)===key(label))) continue
        add({action:'add',section:'skills',destination:'Skills',source:null,text:label,requirement:item.term,requiresConfirmation:true})
      }
    }
    output.push(...current)
  }
  return output
}

const publicOption = ({ lineIndex: _index, skillId: _skillId, ...option }: BoundOption): TailoringSuggestion => option
export function tailoringSuggestionsFor(profile: CareerProfileFull, analysis: AnalysisV3, typical = false, identity: ReviewIdentity = {}): TailoringSuggestion[] {
  return optionRows(profile,analysis,typical,identity).map(publicOption)
}

// Case, whitespace, optional Oxford comma, terminal punctuation, or the
// original exact saved wording. All numbers, polarity, units, word order and
// factual content stay fixed. A factual edit goes to Career Profile/editor.
const editKey = (s: string) => actionWords.reduce((current,[pattern,value])=>current.replace(pattern,value.toLowerCase()),
  key(s).replace(/^\s*i\s+/u,'').replace(/,\s+(and|or)\s+/gu,' $1 ').replace(/\.$/u,'').replace(/\s+([,.])/gu,'$1'))
function allowedEdit(row: BoundOption, text: string) {
  if (!safe(text) || fixed(text) || NOT_A_CLAIM.test(text)) return false
  return editKey(text)===editKey(row.text) || (!row.requiresConfirmation && Boolean(row.source) && editKey(text)===editKey(row.source!))
}

export function planTailoringReview(profile: CareerProfileFull, analysis: AnalysisV3, level: OptimizationLevel, selections: readonly TailoringReviewSelection[],
  options: ReviewIdentity & { typical?: boolean; experienceIds?: readonly string[]; summary?: boolean; skills?: boolean; applicationNotes?: string } = {}): { plan: TailoringReviewPlan } | { error: string } {
  if (!Array.isArray(selections) || selections.length > TAILORING_REVIEW_MAX) return { error:'Choose fewer résumé changes and try again.' }
  const eligible = new Map(optionRows(profile,analysis,options.typical===true,options).filter(row=>row.level===level).map(row=>[row.id,row]))
  const seen = new Set<string>()
  const choices: TailoringReviewPlan['choices'] = []
  const edits = new Map<string, Map<number,{text:string|null; action:TailoringSuggestion['action']; wordingChanged:boolean}>>()
  const priority = new Map<string, number[]>()
  const prioritizedSkills: string[] = []
  const additions = new Map<string, string[]>()
  const skills: TailoringReviewPlan['skills'] = []
  let summary: string | undefined
  for (const item of selections) {
    if (!item || typeof item.id!=='string' || seen.has(item.id)) return {error:'One résumé change was selected twice or is invalid. Review your selections.'}
    seen.add(item.id)
    const row = eligible.get(item.id)
    if (!row || (row.roleId && options.experienceIds && !options.experienceIds.includes(row.roleId)) ||
      (row.section==='summary' && options.summary===false) || (row.section==='skills' && options.skills===false)) {
      return {error:'A selected résumé change is no longer available in this role, level, or section. Open the review again.'}
    }
    if (row.requiresConfirmation && item.confirmedNewFact!==true) return {error:'Confirm the experience or skill for each new line you want to add.'}
    const raw = item.editedText
    if (raw!==undefined && (typeof raw!=='string' || row.action==='remove' || row.action==='prioritize' && row.section==='skills' || !allowedEdit(row,raw))) {
      return {error:'Edited lines can change wording or punctuation, but not add or change facts. For new details, update your Career Profile first.'}
    }
    const text = raw?.trim() ?? row.text
    choices.push({option:publicOption(row),text})
    if (row.section==='summary') { summary=text; continue }
    if (row.section==='skills') {
      if (row.action==='prioritize') prioritizedSkills.push(row.skillId!)
      else skills.push({id:row.id,term:text})
      continue
    }
    const role = row.roleId!
    if (row.action==='add') {
      additions.set(role,[...(additions.get(role)??[]),text])
    } else {
      const prior = edits.get(role) ?? new Map<number,{text:string|null; action:TailoringSuggestion['action']; wordingChanged:boolean}>()
      const index = row.lineIndex!
      const previous = prior.get(index)
      if (previous && !([previous.action,row.action].includes('prioritize') && [previous.action,row.action].includes('replace'))) {
        return {error:'Choose only one change for each saved résumé line.'}
      }
      const direct = {text:row.action==='remove' ? null : text,action:row.action,wordingChanged:row.action==='replace'||raw!==undefined}
      if (previous?.wordingChanged && direct.wordingChanged && previous.text!==direct.text) {
        return {error:'This line has two edited versions. Choose one version of the wording.'}
      }
      prior.set(index,previous?.wordingChanged ? previous : direct)
      edits.set(role,prior)
      if (row.action==='prioritize') priority.set(role,[...(priority.get(role)??[]),index])
    }
  }
  const experience = new Map<string,string[]>()
  for (const role of profile.work_experience) {
    if (!edits.has(role.id) && !additions.has(role.id)) continue
    const approved = edits.get(role.id)
    const lines = role.highlights??[]
    const top = priority.get(role.id)??[]
    const order = [...top, ...lines.map((_line,index)=>index).filter(index=>!top.includes(index))]
    const next = order.flatMap(i=>approved?.has(i) ? [approved.get(i)?.text].filter((x):x is string=>x!==null && x!==undefined) : [lines[i]])
    for (const line of additions.get(role.id)??[]) if (!next.some(saved=>editKey(saved)===editKey(line))) next.push(line)
    experience.set(role.id,next)
  }
  if (options.applicationNotes?.trim()) {
    const notes = planApplicationNotes(options.applicationNotes,profile,level)
    if ('error' in notes) return notes
    const { plan } = notes
    if ((options.experienceIds && [...plan.roles.keys(), ...plan.companies.keys()].some(id=>!options.experienceIds!.includes(id))) ||
        (options.skills===false && plan.omitSkills.size>0)) {
      return {error:'An instruction refers to a résumé role or section you turned off. Turn it on or remove the instruction.'}
    }
    const factAdditions = [...plan.roles.values()].flatMap(group=>group.filter(edit=>edit.action==='add').map(edit=>edit.value))
      .concat([...plan.projects.values()].flat())
    if (factAdditions.some(text=>fixed(text) || NOT_A_CLAIM.test(text))) {
      return {error:'Add credentials or other screening details to your Career Profile first. The résumé instructions cannot introduce them.'}
    }
    if ([...experience.keys()].some(id=>plan.roles.has(id) || plan.companies.has(id)) || skills.some(item=>omitInstructionSkill(plan,item.term)) ||
      profile.skills.some(skill=>prioritizedSkills.includes(skill.id)&&omitInstructionSkill(plan,skill.name))) {
      return {error:'A résumé instruction overlaps a reviewed change. Keep either the instruction or the checked change for that role or skill.'}
    }
    if (!choices.length) {
      const changesRole = profile.work_experience.some(role=>{
        const company = plan.companies.get(role.id)
        if (company!==undefined && company!==role.company) return true
        const applied=applyRoleInstructions(plan,role)
        if (!applied) return false
        const originalDescription=(role.description??'').trim()||null
        return originalDescription!==applied.description || JSON.stringify(role.highlights??[])!==JSON.stringify(applied.bullets)
      })
      const changesProject = (profile.projects??[]).some(project=>projectInstructionResponsibilities(plan,project.id,project.responsibilities)!==project.responsibilities)
      const changesSkills = profile.skills.some(skill=>omitInstructionSkill(plan,skill.name))
      if (!changesRole && !changesProject && !changesSkills) return {error:'Those instructions do not change this résumé. Choose a suggested change or update the instructions.'}
    }
  }
  return {plan:{choices,experience,summary,skills,prioritizedSkills}}
}
