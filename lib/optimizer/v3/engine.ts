import { affirmativeScopeEvidence, controlledRequirementEvidence, directRequirementEvidence, directRequirementQuote, isBroadRequirement, recordedFacet, recoverAdvertSkills, requirementFacets } from './requirementFacets'
import { isWorkStatusRequirement, operatorProjectQuote, operatorScope, workStatusEvidence } from './scopeEvidence'
import { exactExcerpt, nestedExperienceClauses, verifiedAdvertExcerpt } from './jobEvidenceMap'
/**
 * Optimizer v3 engine — default production optimizer.
 *
 *   analyzeV3()  one fast call: requirements, field match, groups A / B / C,
 *                then code re-checks every grouping against the profile text
 *   writeV3()    one fast call per level: summary + bullets (+ new points)
 *                then code checks every bullet; a failing job keeps its own
 *                bullets, a failing new point is dropped
 *
 * Same model as production, thinking off, fastest hosts first
 * (GenerateParams.openRouter). Never touches certificates, education,
 * companies, titles, dates or personal details — they are not in the output.
 */
import { generate } from '@/lib/ai/provider'
import { reviewCvClaims } from './claimReview'
import { inflectedDutyEvidence, positiveStatements } from './claimChecks'
import { extractJsonObject } from '@/lib/ai/extractionPrompt'
import { validateGrounding } from '@/lib/ai/validateGrounding'
import { FAST_HOSTS } from '@/lib/resumeParse/pipeline'
import type { CareerProfileFull } from '@/types/careerProfile'
import type { OptimizationLevel } from '@/types/package'
import { containsTermRaw, containsTermInSentence, contentStems, stem, stemsMatch, tokenize } from '../text'
import { gccExperience, totalExperienceYears } from '@/lib/experienceYears'
import { gccCountryFromLocation } from '@/lib/jobMatch/gccLocation'
import { entrySourceText } from '../evidence'
import { experienceRequirementMet } from '../experienceMet'
import type { JobTargetProfile, KeywordKind } from '../types'
import { assessEducationRequirement, type EducationAssessment } from './educationEvidence'
import { assessScreeningCredential } from '../scoreV2'
import { drivingLicenceLine } from '@/lib/resumeDocument'
import { ANALYSIS_SYSTEM, analysisUser, currentTitle, jobKeys, maxNewPoints, writerSystem, writerUser, type WriterLists } from './prompts'

export type Group = 'A' | 'B' | 'C' | 'U'
export type FieldMatch = 'same' | 'related' | 'different'

export interface Requirement {
  term: string
  importance: 'must' | 'nice'
  kind: string
  group: Group
  /** Profile location: a work_experience id, 'summary', or null. */
  location: string | null
  quote: string | null
  advertQuote?: string | null
  /** Why code changed the model's group, if it did. */
  regrouped?: string
  educationAssessment?: EducationAssessment
  coverageFacet?: boolean
  scopeReview?: boolean
  experienceAssessment?: ReturnType<typeof experienceRequirementMet>
}

export interface AnalysisV3 {
  jobField: string
  candidateField: string
  fieldMatch: FieldMatch
  requirements: Requirement[]
  ms: number
  inputTokens: number
  outputTokens: number
}

const FAST = { reasoningOff: true, preferHosts: FAST_HOSTS }
const LANGUAGE = /\b(arabic|english|hindi|urdu|tagalog|french|malayalam|tamil|bengali|nepali|sinhala|mandarin|russian|german|spanish|language)\b/i
const FIXED_KINDS = new Set(['work_status', 'experience_years', 'education', 'certification', 'licence'])
const B_KINDS = new Set(['responsibility', 'skill', 'domain', 'soft_skill', 'equipment'])
const KINDS = new Set(['skill', 'tool', 'standard', 'equipment', 'responsibility', 'domain', 'certification', 'licence', 'education', 'experience_years', 'soft_skill', 'work_status'])

function profileWide(p: CareerProfileFull): string {
  return [
    p.professional_summary ?? '',
    ...(p.skills ?? []).map((s) => s.name),
    ...(p.certifications ?? []).map((c) => `${c.name} ${c.issuer ?? ''}`),
    ...(p.education ?? []).map((e) => `${e.degree} ${e.field_of_study ?? ''} ${e.institution}`),
  ].join('\n')
}

/** Quote check that ignores punctuation and spacing ("Bachelor of Technology, Mechanical"). */
function quoteIn(haystack: string, quote: string | null): boolean {
  if (!quote) return false
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim()
  const q = n(quote)
  return q.length >= 3 && n(positiveStatements(haystack)).includes(q)
}

function locationText(p: CareerProfileFull, loc: string | null): string {
  if (!loc) return ''
  if (loc === 'summary') return profileWide(p)
  const e = p.work_experience.find((x) => x.id === loc)
  return e ? entrySourceText(e) : ''
}

export function regroupEducationRequirement(r: Requirement, profile: CareerProfileFull): Requirement {
  const educationAssessment = assessEducationRequirement(profile.education ?? [], r.term, true)
  return { ...r,
    group: educationAssessment.status === 'met' ? 'A' : educationAssessment.status === 'unknown' ? 'U' : 'C',
    location: educationAssessment.status === 'met' ? 'summary' : null,
    quote: educationAssessment.status === 'met' ? educationAssessment.evidence : null,
    educationAssessment,
  }
}

export function regroupExperienceRequirement(r: Requirement, profile: CareerProfileFull): Requirement {
  const met = experienceRequirementMet(profile, r.term, undefined, 2)
  return { ...r, group:met.status === 'unknown' ? 'U' : met.status === 'met' ? 'A' : 'C',
    location:met.source?.roleId ?? 'summary', quote:met.source?.quote ?? null, experienceAssessment:met }
}

/** Where a term literally appears in the profile, if anywhere. */
function literalLocations(p: CareerProfileFull, term: string): string[] {
  const out: string[] = []
  if (containsTermRaw(positiveStatements(profileWide(p)), term)) out.push('summary')
  for (const e of p.work_experience ?? []) if (containsTermRaw(positiveStatements(entrySourceText(e)), term)) out.push(e.id)
  return out
}

function roleDuties(role: CareerProfileFull['work_experience'][number]): string {
  return [role.description, ...(role.highlights ?? [])].filter(Boolean).join('\n')
}

/** For explicitly scoped requirements, accept only the candidate's own positive sentence. */
function directProfileProof(profile: CareerProfileFull, term: string, duty: boolean) {
  for (const role of profile.work_experience ?? []) {
    const quote = directRequirementQuote(roleDuties(role), term, duty)
    if (quote) return { location: role.id, quote }
  }
  if (!duty) for (const text of [profile.professional_summary ?? '', ...(profile.skills ?? []).map(skill => skill.name)]) {
    const quote = directRequirementQuote(text, term, false)
    if (quote) return { location: 'summary', quote }
  }
  return null
}

export async function analyzeV3(profile: CareerProfileFull, targetTitle: string, jd: string | null, route = 'opt-lab/v3'): Promise<AnalysisV3> {
  const t0 = Date.now()
  const keys = jobKeys(profile)
  const res = await generate({
    system: ANALYSIS_SYSTEM,
    user: analysisUser(profile, targetTitle, jd),
    maxTokens: 6000,
    temperature: 0,
    route,
    configKey: 'job_description',
    stallTimeoutMs: 45_000,
    openRouter: FAST,
  })
  const raw = extractJsonObject(res.text) as Record<string, unknown> | null
  if (!raw || !Array.isArray(raw.requirements)) throw new Error('analysis unparseable')
  const fieldMatch: FieldMatch = raw.field_match === 'same' || raw.field_match === 'related' ? raw.field_match : 'different'
  const toId = (j: unknown) => (j === 'summary' ? 'summary' : keys.find((k) => k.key === j)?.id ?? null)

  const requirements: Requirement[] = []
  const seen = new Set<string>()
  const nested = nestedExperienceClauses(jd)
  const listedSkills = new Set((profile.skills ?? []).map(skill => skill.name.trim().toLowerCase()))
  // These flags are created in application code, never trusted from the model.
  type AnalysisRow = Record<string, unknown> & { facet?: true; scope?: true }
  const adminRows: AnalysisRow[] = (jd ?? '').split(/\r?\n|;|(?<=[.!?])\s+/u).flatMap(text => {
    const term = text.trim().replace(/^[-*•]\s*/, '').replace(/[.!]$/, '').trim()
    return term.length <= 200 && isWorkStatusRequirement(term) && /\b(?:required|valid|willing|willingness|must|only|eligible)\b/i.test(term)
      ? [{term, kind:'work_status', advert_quote:term, importance:/\b(?:preferred|desirable)\b/i.test(term)?'nice':'must'}] : []
  })
  const modelRows: AnalysisRow[] = (raw.requirements as unknown[]).filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object' && !Array.isArray(row))).map(row => {
    const { facet: _facet, scope: _scope, ...fields } = row
    const term = typeof row.term==='string' ? row.term.trim() : ''
    const kind = KINDS.has(String(row.kind)) ? String(row.kind) : 'skill'
    return { ...fields, kind: isWorkStatusRequirement(term) ? 'work_status' : /^\s*(?:(?:min(?:imum)?|at least)\s+)?\d{1,2}\s*\+?\s*(?:years?|yrs?)\b/i.test(term) ? 'experience_years' : kind }
  })
  const rows = [...adminRows, ...modelRows.filter(row =>
    row.kind !== 'work_status' || !adminRows.some(admin => Boolean(exactExcerpt(String(admin.term), row.term))))]
  const recoveredSkills = new Map(recoverAdvertSkills(jd).map(atom => [atom.term.toLowerCase(), atom]))
  const expanded = rows.map(row => {
    const term = typeof row.term === 'string' ? row.term.trim() : ''
    const recovered = recoveredSkills.get(term.toLowerCase())
    if (recovered && ['tool','skill','equipment','soft_skill'].includes(String(row.kind))) {
      row = { ...row, advert_quote: recovered.advert_quote, importance: recovered.importance }
    }
    const quote = verifiedAdvertExcerpt(jd, term, row.advert_quote)
    if (!quote) return { row, facets: [] as AnalysisRow[], scope: null as AnalysisRow | null }
    // A positive radio decision can never cover a bundled fragment. Where
    // the structure is clear use coverage facets and keep parent scope visible.
    const facets: AnalysisRow[] = requirementFacets(term, String(row.kind)).flatMap(atom =>
      exactExcerpt(quote, atom.term) ? [{ term:atom.term, kind:atom.kind, advert_quote:quote, importance:row.importance, facet:true as const }] : [])
    if (facets.length >= 2) return { row, facets, scope: {...row, scope:true as const} }
    if (row.kind === 'skill' || row.kind === 'tool') {
      const items = term.split(/\s+and\s+/i).map(value => value.trim())
      if (items.length >= 2 && items.length <= 4 && !listedSkills.has(term.toLowerCase()) && items.every(item => listedSkills.has(item.toLowerCase()))) {
        return { row, facets:items.map(term => ({ ...row, term, advert_quote:quote })), scope:null }
      }
    }
    return { row, facets:[], scope:isBroadRequirement(term,String(row.kind))?{...row,scope:true as const}:null }
  })
  const explicit = new Set(expanded.filter(x=>!x.facets.length && !x.scope).map(x=>String(x.row.term).trim().toLowerCase()))
  const advertSkills: AnalysisRow[] = [...recoveredSkills.values()]
    .filter(atom => !explicit.has(atom.term.toLowerCase()))
    .map(atom => ({ ...atom, facet: true }))
  // Fixed screens remain first. Put required coverage ahead of preferred
  // groups; scope details may not consume slots reserved for the scorer.
  const parsed: AnalysisRow[] = [
    ...expanded.filter(x=>FIXED_KINDS.has(String(x.row.kind))).map(x=>x.row),
    ...(['must','nice'] as const).flatMap(importance => {
      const subset = expanded.filter(x=>!FIXED_KINDS.has(String(x.row.kind)) && (x.row.importance==='nice'?'nice':'must')===importance)
      return [...subset.flatMap(x=>x.scope ? [] : x.facets.length ? x.facets : [x.row]),
        ...advertSkills.filter(row => row.importance === importance),
        ...subset.flatMap(x=>x.facets.filter(a=>a.facet && !explicit.has(String(a.term).toLowerCase())))]
    }),
    ...expanded.flatMap(x=>x.scope?[x.scope]:[]),
  ]
  const nestedExcerpts = nested.map(r => r.advert_quote)
  const overlapsNested = (r: Record<string, unknown>) =>
    r.kind === 'experience_years' && nestedExcerpts.some(text =>
      exactExcerpt(text, r.term) || exactExcerpt(typeof r.advert_quote === 'string' ? r.advert_quote : null, text))
  for (const r of [...nested.map(row => ({ ...row, kind: 'experience_years' })), ...parsed.filter(r => !overlapsNested(r))] as Array<Record<string, unknown>>) {
    const term = String(r.term ?? '').trim()
    if (requirements.length >= 52) break
    if (r.scope !== true && requirements.filter(x=>!x.scopeReview).length >= 40) continue
    if (!term || term.length > (r.scope === true ? 320 : 200) || seen.has(term.toLowerCase())) continue
    const parsedKind = KINDS.has(String(r.kind)) ? String(r.kind) : 'skill'
    const kind = parsedKind !== 'education' && assessEducationRequirement([], term, true).reason === 'no_degree_record' ? 'education' : parsedKind
    const advertQuote = verifiedAdvertExcerpt(jd, term, r.advert_quote)
    if (jd?.trim() && !advertQuote) continue
    seen.add(term.toLowerCase())
    const importance = r.importance === 'nice' || operatorScope(term) && /\b(?:a (?:strong |distinct )?advantage|an asset|preferred|desirable|a plus)\b/i.test(advertQuote ?? term) ? 'nice' : 'must'
    if (kind === 'work_status') {
      requirements.push({ term, importance, kind, group:'U', location:'summary', quote:workStatusEvidence(profile, term), advertQuote })
      continue
    }
    if (r.scope === true) {
      requirements.push({ term, importance, kind, group:'U', location:null, quote:null, advertQuote, scopeReview:true })
      continue
    }
    if (r.facet === true) {
      const duty = kind === 'responsibility'
      const role = profile.work_experience.find(role => controlledRequirementEvidence(term)
        ? directRequirementEvidence(roleDuties(role), term, duty)
        : recordedFacet(roleDuties(role), term, duty))
      const skill = !duty && (profile.skills ?? []).some(s => controlledRequirementEvidence(term)
        ? directRequirementEvidence(s.name, term, false) : recordedFacet(s.name, term, false))
      requirements.push({ term, importance, kind, group:role || skill?'A':'C', location:role?.id ?? (skill?'summary':null), quote:null, advertQuote, coverageFacet:true })
      continue
    }
    let group: Group = r.group === 'A' || r.group === 'B' ? r.group : 'C'
    let location = toId(r.job)
    let quote = typeof r.quote === 'string' && r.quote.trim() ? r.quote.trim() : null
    const owner = (profile.work_experience ?? []).find(role => role.id === location)
    const ownerDuties = [owner?.description, ...(owner?.highlights ?? [])].filter(Boolean).join('\n')
    let regrouped: string | undefined

    // Code re-checks every grouping against the profile's own text.
    const controlled = !FIXED_KINDS.has(kind) && controlledRequirementEvidence(term)
    const proof = controlled ? directProfileProof(profile, term, kind === 'responsibility') : null
    const affirmativeOwnerQuote = quoteIn(ownerDuties, quote) && (!controlled || affirmativeScopeEvidence(quote))
    const literal = controlled ? (proof ? [proof.location] : []) : literalLocations(profile, term)
    if (kind === 'responsibility' && !controlled && !literal.length) {
      const provenRole = profile.work_experience.find(role => [role.description, ...(role.highlights ?? [])]
        .some(line => typeof line === 'string' && inflectedDutyEvidence(line, term)))
      if (provenRole) literal.push(provenRole.id)
    }
    if (kind === 'education') {
      requirements.push(regroupEducationRequirement({ term, importance, kind, group, location, quote, advertQuote }, profile))
      continue
    }
    if (kind === 'certification' || kind === 'licence') {
      // Work with certified vendors or coordination of testing does not prove
      // that the candidate holds their own named credential.
      const credentialLines = (profile.certifications ?? []).map(row => row.name)
      const lines = kind === 'certification' ? credentialLines : [drivingLicenceLine(profile) ?? '', ...credentialLines]
      const evidence = lines.find(line => assessScreeningCredential([line], term).status === 'met') ?? null
      requirements.push({term, importance, kind, group: evidence ? 'A' : 'C', location: evidence ? 'summary' : null, quote:evidence, advertQuote})
      continue
    }
    if (kind === 'experience_years') {
      requirements.push(regroupExperienceRequirement({ term, importance, kind, group, location, quote, advertQuote }, profile))
      continue
    }
    const operators = operatorScope(term)
    if (operators) {
      const role = profile.work_experience.find(entry => operatorProjectQuote(roleDuties(entry), operators))
      const operatorQuote = role ? operatorProjectQuote(roleDuties(role), operators) : null
      requirements.push({ term, importance, kind, group:operatorQuote?'A':'C', location:role?.id ?? null, quote:operatorQuote, advertQuote })
      continue
    }
    if (literal.length) {
      if (group !== 'A') regrouped = `${group}->A (written in the profile)`
      group = 'A'
      location = literal[0]
      if (proof) { quote = proof.quote; regrouped = 'affirmative evidence in the profile' }
    } else if (group === 'A') {
      // The quote must exist AND be about the requirement: "Seeking to leverage
      // my expertise" is in the CV but proves nothing about "English proficiency".
      if (controlled || !(location && quoteIn(locationText(profile, location), quote) && containsTermInSentence(quote, term))) {
        // The model saw it as shown but quoted loosely: same-field and an
        // addable kind -> a new point (judged by the new-point rules), else C.
        group = B_KINDS.has(kind) && fieldMatch !== 'different' && location && location !== 'summary' && affirmativeOwnerQuote ? 'B' : 'C'
        regrouped = `A->${group} (quote not found in the profile)`
      }
    } else if (group === 'B') {
      const why =
        !B_KINDS.has(kind) ? `kind ${kind} is never added`
        : fieldMatch === 'different' ? 'different field'
        : !location || location === 'summary' ? 'no job given'
        : !affirmativeOwnerQuote ? 'related work duty not found'
        : null
      if (why) { group = 'C'; regrouped = `B->C (${why})` }
    }
    // Spoken languages are facts, never assumed from the job or location.
    if (LANGUAGE.test(term) && !literal.length) {
      if (group !== 'C') regrouped = `${group}->C (a language the profile does not name)`
      group = 'C'
    }
    requirements.push({ term, importance, kind, group, location, quote, advertQuote, regrouped })
  }
  if (jd?.trim() && !requirements.length) throw new Error('no job requirements could be traced to the advert')
  return {
    jobField: String(raw.job_field ?? ''),
    candidateField: String(raw.candidate_field ?? ''),
    fieldMatch,
    requirements,
    ms: Date.now() - t0,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
  }
}

/** Which B requirements a level may add. */
export function addableAt(a: AnalysisV3, level: OptimizationLevel): Requirement[] {
  if (level === 'easy') return []
  const b = a.requirements.filter((r) => r.group === 'B' && !r.coverageFacet && !r.scopeReview)
  return level === 'moderate' ? b.filter((r) => r.importance === 'must') : b
}

export function writerLists(profile: CareerProfileFull, a: AnalysisV3, level: OptimizationLevel): WriterLists {
  const keys = jobKeys(profile)
  const keyOf = (loc: string | null) => (loc === 'summary' ? 'summary' : keys.find((k) => k.id === loc)?.key ?? 'summary')
  const addable = addableAt(a, level)
  const addSet = new Set(addable)
  return {
    fieldLine: `${a.fieldMatch} field (${a.candidateField || 'candidate'} -> ${a.jobField || 'job'})`,
    // Years, education, certificates and licences are fixed facts shown elsewhere
    // on the CV — a "must appear exactly" keyword for them could only be met by
    // copying the advert's numbers. They stay off the writer's list.
    a: a.requirements.filter((r) => r.group === 'A' && !r.coverageFacet && !r.scopeReview && !FIXED_KINDS.has(r.kind)).map((r) => {
      const placements = controlledRequirementEvidence(r.term) ? [] : literalLocations(profile, r.term)
      return { term:r.term, where: placements.length ? placements.map(keyOf).slice(0, 3) : [keyOf(r.location)] }
    }),
    b: addable.map((r) => ({ term: r.term, job: keyOf(r.location), quote: r.quote ?? '' })),
    c: a.requirements.filter((r) => !r.coverageFacet && !r.scopeReview && (r.group === 'C' || (r.group === 'B' && !addSet.has(r)))).map((r) => r.term),
  }
}

/**
 * A job with no duties of its own — common in Gulf "biodata" CVs that list
 * employer, title and dates only. There is nothing to reword, so every line
 * written for it is an ADDED line (launch audit 2026-10-02: such lines were
 * shown as "reworded from your profile", including "Supervised junior
 * accountants" for a CV that never said so).
 */
export function hasOwnDuties(e: { highlights?: string[] | null; description?: string | null }): boolean {
  return (e.highlights ?? []).some((h) => h.trim() !== '') || !!e.description?.trim()
}

/**
 * Region words a candidate who WORKED in the Gulf may use (launch audit
 * 2026-10-02): his roles named Oman, so "Gulf experience" was rejected as a
 * word copied from the advert and the whole summary was thrown away.
 */
export const REGION_WORDS = ['Gulf', 'GCC', 'Arabian Gulf', 'Middle East', 'MENA', 'Gulf region', 'GCC region']

export function workedInGcc(profile: CareerProfileFull): boolean {
  return gccExperience(profile.work_experience ?? [], (l) => gccCountryFromLocation(l)?.country ?? null).roles > 0
}

/**
 * Supply a genuinely useful opening only when a supported duration is known.
 * A free-standing "Experienced [title]." repeats the heading without evidence.
 */
export function withOpener(summary: string, profile: CareerProfileFull): string {
  const title = currentTitle(profile)
  if (!summary.trim() || !title || title.startsWith('(none')) return summary
  const escapedTitle = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const withoutFiller = summary.trim().replace(new RegExp(`^Experienced\\s+${escapedTitle}\\s*[.!?](?:\\s+|$)`, 'i'), '')
  if (!withoutFiller) return ''
  const first = withoutFiller.split(/(?<=[.!?])\s+/)[0] ?? ''
  if (first.toLowerCase().includes(title.toLowerCase()) || /\d+\+?\s*(?:years?|yrs)/i.test(first)) return withoutFiller
  const stated = profile.professional_summary?.match(/\b(\d{1,2}\+?)\s*(?:years?|yrs)\b/i)?.[1]
  const years = stated ?? (totalExperienceYears(profile) || null)
  return years ? `${title} with ${years} years of experience. ${withoutFiller}` : withoutFiller
}

/** `added`: list-B terms an enhanced rewrite brings in (shown in yellow the first time). */
export interface WrittenBullet { text: string; isNew: boolean; added?: string[] }
export interface WrittenJob { id: string; bullets: WrittenBullet[]; keptOriginal: boolean; droppedNew: string[] }

const FILLER_TAIL = /(?:,\s*|\s+and\s+)(?:ensur\w*|facilitat\w*|contributing to)\b[^.;]*[.;]?\s*$/i
const FILLER_LEAD = /^(?:,\s*|\s+and\s+)(?:ensur\w*|facilitat\w*|contributing to)\b/i

/**
 * Cut an ", ensuring accuracy and completeness" tail the model adds to sound
 * busy. Only when the tail names no job keyword, holds no number, and is not
 * something the profile itself says — so it only ever removes fluff, never a
 * fact or an ATS keyword. The model ignores "no filler" in the prompt, so this
 * is enforced here.
 */
export function trimFiller(text: string, source: string, terms: readonly string[]): string {
  const m = text.match(FILLER_TAIL)
  if (!m || m.index === undefined) return text
  const head = text.slice(0, m.index).replace(/[,;:\s]+$/, '')
  const tail = m[0]
  if (head.split(/\s+/).length < 6 || /\d/.test(tail) || terms.some((t) => containsTermRaw(tail, t))) return text
  // "and ensured timely payments to vendors" is the profile's own fact: a tail
  // whose first clause mostly comes from the profile stays.
  const said = contentStems(tail.replace(FILLER_LEAD, '').split(',')[0])
  const src = contentStems(source)
  if (said.length && said.filter((s) => src.some((x) => stemsMatch(s, x))).length / said.length >= 0.6) return text
  return head + '.'
}

const STUFF_TAIL = /(?:,\s*|\s+and\s+)(?:ensur\w*|facilitat\w*|contributing to|demonstrat\w*|providing|supporting|applying|leveraging|utiliz\w*|showcasing|enabling)\b[^.;]*[.;]?\s*$/i
const STUFF_LEAD = /^(?:,\s*|\s+and\s+)(?:ensur\w*|facilitat\w*|contributing to|demonstrat\w*|providing|supporting|applying|leveraging|utiliz\w*|showcasing|enabling)\b/i

/** A ", facilitating stakeholder management" tail that carries job keywords — or null. */
export function stuffedTail(text: string, terms: readonly string[]): { head: string; inTail: string[] } | null {
  const m = text.match(STUFF_TAIL)
  if (!m || m.index === undefined) return null
  const head = text.slice(0, m.index).replace(/[,;:\s]+$/, '')
  if (head.split(/\s+/).length < 6 || /\d/.test(m[0])) return null
  const inTail = terms.filter((t) => containsTermRaw(m[0], t))
  return inTail.length ? { head, inTail } : null
}

/**
 * Keyword stuffing, cut where it costs the ATS nothing (founder, 2026-10-02:
 * lines like "…, facilitating stakeholder management" pass the software but
 * read as robotic to the recruiter who reads next). A tail of job keywords is
 * cut ONLY when every keyword in it already appears elsewhere in the CV —
 * summary, skills or another line — so the ATS still finds each one. A tail
 * the profile itself states is a fact and stays; numbers always stay; the
 * candidate's own unchanged lines and added points are never touched.
 */
export function trimStuffedTails(jobs: WrittenJob[], summary: string, skills: readonly string[], terms: readonly string[], sourceOf: (id: string) => string): { jobs: WrittenJob[]; cut: number } {
  const out = jobs.map((j) => ({ ...j, bullets: j.bullets.map((b) => ({ ...b })) }))
  let cut = 0
  for (const j of out) {
    if (j.keptOriginal) continue
    const src = contentStems(sourceOf(j.id))
    for (const b of j.bullets) {
      if (b.isNew) continue
      const s = stuffedTail(b.text, terms)
      if (!s) continue
      const said = contentStems(b.text.slice(s.head.length).replace(STUFF_LEAD, '').split(',')[0])
      if (said.length && said.filter((x) => src.some((y) => stemsMatch(x, y))).length / said.length >= 0.6) continue
      const rest = [summary, ...skills, ...out.flatMap((o) => o.bullets.filter((x) => x !== b).map((x) => x.text))].join('\n')
      if (!s.inTail.every((t) => containsTermRaw(rest, t))) continue
      b.text = s.head + '.'
      cut++
    }
  }
  return { jobs: out, cut }
}

export const numbersIn = (t: string) => t.match(/\d+(?:[.,]\d+)*/g) ?? []
/** The number as a whole number: "25" is not in "2025". */
export const hasNumber = (text: string, n: string) => new RegExp(`(?<![\\d.,])${n.replace(/[.,]/g, '[.,]')}(?![\\d])`).test(text)

/** Share of a bullet's own content words (the added terms left out) that the job's real text has. */
export function ownShare(text: string, source: string, added: readonly string[]): number {
  let rest = text
  for (const t of added) rest = rest.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ')
  const mine = contentStems(rest)
  if (!mine.length) return 0
  const theirs = contentStems(source)
  return mine.filter((s) => theirs.some((x) => stemsMatch(s, x))).length / mine.length
}
export interface WriteV3Result {
  level: OptimizationLevel
  summary: string
  summaryKeptOriginal: boolean
  /** List-B terms the summary brings in that the profile does not state. */
  summaryAdded: string[]
  jobs: WrittenJob[]
  skillsOrder: string[]
  ms: number
  inputTokens: number
  outputTokens: number
  /** Problems the checks caught (and fixed by falling back or dropping). */
  caught: string[]
}

const CERTISH = /\b(certifi\w*|licen[cs]\w*|degree|diploma|bachelor|master'?s?|registered with|accredit\w*)\b/i

/** Only reproduce the exact confirmed concept, not any embellishment drafted by a model. */
export function confirmedDutyText(term: string): string | null {
  const clean = term.trim().replace(/\s+/g, ' ')
  if (!clean || clean.length > 100 || clean.split(' ').length > 9
      || !/^[\p{L}\p{N}][\p{L}\p{N} &'’/()+-]*$/u.test(clean)
      || /\b(no|never|not|pending|licensed|certified|authorised|authorized|led|owned|managed)\b/i.test(clean)) return null
  // Retain the user's specified term verbatim; do not infer seniority, scope or an outcome.
  return `Experience with ${clean}.`
}

const RECOVERY_STOP = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'of', 'on', 'the', 'to'])
const STANDALONE_EXCLUSION = /^(?:(?:i|we)\s+)?(?:did\s+not|never(?=\s+(?:perform|lead|led|manage|managed|approv|own|operat|administer|certif|sign))|was\s+not\s+responsible\s+for|were\s+not\s+responsible\s+for)\s+/i

function sourceStatements(text: string): string[] {
  const out: string[] = []
  let current = ''
  let brackets = 0
  for (const token of text.split(/((?<!\b(?:Mr|Ms|Dr|No|vs|[A-Z]\.(?:[A-Z]|Sc|Tech))\.)(?<=[.!?])\s+(?=[\p{Lu}\p{N}])|;\s*|\n+)/u)) {
    if (!token) continue
    if (/^(?:;\s*|\s+)$/.test(token) && brackets === 0) {
      if (current.trim()) out.push(current.trim())
      current = ''
      continue
    }
    current += token
    brackets += (token.match(/[([]/g)?.length ?? 0) - (token.match(/[)\]]/g)?.length ?? 0)
  }
  if (current.trim()) out.push(current.trim())
  return out
}

function recoveryWords(text: string): string[] {
  const equivalent = text.replace(/\bper\s+month\b/gi, 'monthly')
  return [...new Set(tokenize(equivalent).filter(t => !RECOVERY_STOP.has(t) && !/^\d/.test(t)).map(stem))]
}

function wordingCovered(source: string, candidate: readonly string[]): boolean {
  const wanted = recoveryWords(source)
  if (!wanted.length) return candidate.some(s => s.trim().toLowerCase() === source.trim().toLowerCase())
  const allCovered = (texts: readonly string[]) => {
    const have = texts.flatMap(recoveryWords)
    return wanted.every(w => have.some(t => stemsMatch(w, t)))
  }
  const numbers = source.match(/\d+(?:[.,]\d+)*(?:\+|%)?/g) ?? []
  // Recover only when role-local words and figures are not retained; numbered
  // statements require one candidate bullet to retain their whole context.
  if (!numbers.length) return allCovered(candidate)
  return candidate.some(text => allCovered([text]) && numbers.every(n => {
    const shape = n.replace(/[.,]/g, '[.,]').replace('+', '\\+')
    return new RegExp(`(?<![\\d.,])${shape}(?![\\d+%])`).test(text)
  }))
}

/** Restore only uncovered role-local source statements, not entire composite input rows. */
export function restoreRoleStatements(original: readonly string[], rewritten: readonly string[]): {
  restored: string[]
  contradictsExclusion: boolean
} {
  const accepted = rewritten.filter(t => t.trim())
  const actual = accepted.flatMap(sourceStatements).filter(t => !STANDALONE_EXCLUSION.test(t))
  const restored: string[] = []
  for (const source of original.flatMap(sourceStatements)) {
    if (STANDALONE_EXCLUSION.test(source)) {
      // Do not print an explicit "did not do X" gap in a tailored résumé,
      // but never replace it with an affirmative paraphrase of X.
      if (wordingCovered(source.replace(STANDALONE_EXCLUSION, ''), actual)) return { restored: [], contradictsExclusion: true }
      continue
    }
    if (wordingCovered(source, [...accepted, ...restored])) continue
    const line = source.replace(/^[a-z](?=[a-z]+\b)/, c => c.toUpperCase())
    restored.push(/[.!?]$/.test(line) ? line : line + '.')
  }
  return { restored, contradictsExclusion: false }
}

export async function writeV3(profile: CareerProfileFull, targetTitle: string, jd: string | null, a: AnalysisV3, level: OptimizationLevel, route = 'opt-lab/v3'): Promise<WriteV3Result> {
  const t0 = Date.now()
  const keys = jobKeys(profile)
  const lists = writerLists(profile, a, level)
  const res = await generate({
    system: writerSystem(targetTitle, level),
    user: writerUser(profile, targetTitle, jd, lists),
    maxTokens: 6000,
    temperature: 0.2,
    route,
    configKey: 'optimization',
    stallTimeoutMs: 60_000,
    openRouter: FAST,
  })
  const raw = extractJsonObject(res.text) as Record<string, unknown> | null
  if (!raw) throw new Error('writer unparseable' + (res.truncated ? ' (truncated)' : ''))
  const caught: string[] = []

  // ---- what the model wrote, mapped back to real job ids
  const byId = new Map<string, WrittenBullet[]>()
  for (const j of Array.isArray(raw.jobs) ? (raw.jobs as Array<Record<string, unknown>>) : []) {
    const id = keys.find((k) => k.key === j.id)?.id
    if (!id) continue
    const bullets = (Array.isArray(j.bullets) ? j.bullets : []).map((b: unknown) =>
      typeof b === 'string' ? { text: b, isNew: false } : { text: String((b as Record<string, unknown>)?.text ?? ''), isNew: (b as Record<string, unknown>)?.new === true },
    ).filter((b: { text: string }) => b.text.trim())
    byId.set(id, bullets)
  }
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : ''

  // Only the original employer's evidence may support a rewritten duty.
  // Confirmed reminders are rendered separately by buildV3, never as rewrite evidence.
  const addable = addableAt(a, level)
  const approved = new Map<string, string[]>()
  for (const r of a.requirements.filter((x) => x.group === 'A' && !FIXED_KINDS.has(x.kind))) {
    for (const loc of new Set([...literalLocations(profile, r.term), ...(r.location ? [r.location] : [])])) {
      approved.set(loc, [...(approved.get(loc) ?? []), r.term])
    }
  }
  if (workedInGcc(profile)) {
    approved.set('summary', [...(approved.get('summary') ?? []), ...REGION_WORDS])
  }
  approved.set('summary', [...(approved.get('summary') ?? []), ...a.requirements.filter(x => x.group === 'A' && !FIXED_KINDS.has(x.kind)).map(x => x.term)])
  const importText = jd?.trim() ? jd : a.requirements.map((r) => r.term).join('\n')
  const asOutput = {
    summary: { generated: summary },
    experience_blocks: keys.filter((k) => byId.has(k.id)).map((k) => ({ profile_experience_id: k.id, was_optimized: true, generated_bullets: byId.get(k.id)!.filter((b) => !b.isNew).map((b) => b.text) })),
    skills_order: (profile.skills ?? []).map((s) => s.id),
  }
  const v = validateGrounding(profile, asOutput, asOutput.skills_order, { jobDescription: importText, approvedTerms: approved })
  const ownerId = (o: unknown) => (typeof o === 'object' && o && 'experienceId' in o ? String((o as { experienceId: string }).experienceId) : String(o))
  const failedOwners = new Set(v.failures.filter((f) => f.severity === 'hard' && f.owner !== 'skills_order').map((f) => {
    const id = ownerId(f.owner)
    // offendingValue is user content: the lab shows it; a production log must not.
    caught.push(`${f.code}@${id === 'summary' ? 'summary' : keys.find((k) => k.id === id)?.key ?? id}${f.offendingValue ? ` "${f.offendingValue}"` : ''}`)
    return id
  }))
  // A summary that fails on one sentence loses that sentence, not everything:
  // drop each sentence carrying an offending value, keep it if 2+ sentences remain
  // and they pass the same check.
  let finalSummary = summary
  if (summary && failedOwners.has('summary')) {
    const bad = v.failures.filter((f) => f.severity === 'hard' && f.owner === 'summary').map((f) => f.offendingValue ?? '')
    const kept = summary.split(/(?<=[.!?])\s+/).filter((s) => !bad.some((x) => x && s.toLowerCase().includes(x.toLowerCase())))
    const retry = kept.join(' ')
    const ok =
      kept.length >= 2 && bad.every(Boolean) &&
      !validateGrounding(profile, { summary: { generated: retry }, experience_blocks: [], skills_order: asOutput.skills_order }, asOutput.skills_order, { jobDescription: importText, approvedTerms: approved })
        .failures.some((f) => f.severity === 'hard' && f.owner === 'summary')
    if (ok) { finalSummary = retry; failedOwners.delete('summary'); caught.push('summary_sentence_removed') }
  }
  // B reminders must not leak into rewritten claims; A is allowed only where evidenced.
  const leaks = (text: string, source: string, owner: string) => a.requirements
    .filter(r => containsTermRaw(text, r.term) && !containsTermRaw(positiveStatements(source), r.term)
      && (r.group !== 'A' || !(approved.get(owner) ?? []).includes(r.term)))
    .map(r => r.term)

  // The summary too: a sentence bringing in a C term loses that sentence
  // (2+ sentences must remain), else the original summary is kept.
  const wholeProfile = [profileWide(profile), ...profile.work_experience.map(entrySourceText)].join('\n')
  if (finalSummary && !failedOwners.has('summary')) {
    const sentences = finalSummary.split(/(?<=[.!?])\s+/)
    const clean = sentences.filter((s) => !leaks(s, wholeProfile, 'summary').length)
    if (clean.length < sentences.length) {
      caught.push(`c_term_in_summary "${sentences.flatMap((s) => leaks(s, wholeProfile, 'summary')).join(', ')}"`)
      if (clean.length >= 2) finalSummary = clean.join(' ')
      else failedOwners.add('summary')
    }
  }
  if (finalSummary && !failedOwners.has('summary')) {
    const opened = withOpener(finalSummary, profile)
    if (opened !== finalSummary) caught.push('summary_opener_refined')
    finalSummary = opened
  }
  const summaryKeptOriginal = !finalSummary || failedOwners.has('summary')
  const allTerms = a.requirements.map((r) => r.term)

  const jobs: WrittenJob[] = keys.map(({ key, id }) => {
    const e = profile.work_experience.find((x) => x.id === id)!
    const original = (e.highlights ?? []).map((t) => ({ text: t, isNew: false }))
    const written = byId.get(id)
    if (!written || !written.length) { caught.push(`no_output@${key}`); return { id, bullets: original, keptOriginal: true, droppedNew: [] } }
    const source = entrySourceText(e)
    const ownDuties = hasOwnDuties(e)
    const cap = !ownDuties || level === 'easy' ? 0 : maxNewPoints(level)
    const rewritten = written.filter((b) => !b.isNew)
    let keptOriginal = failedOwners.has(id)
    if (!keptOriginal && rewritten.some((b) => leaks(b.text, source, id).length)) { caught.push(`c_term_in_rewrite@${key}`); keptOriginal = true }
    const mine = addable.filter(r => r.location === id)
    const droppedNew: string[] = []
    let accepted = 0
    const newOk = written.filter(b => b.isNew).filter(b => {
      const matched = addable.filter(r => containsTermRaw(b.text, r.term))
      const why = accepted >= cap ? 'suggestion limit'
        : /\d/.test(b.text) ? 'number'
        : CERTISH.test(b.text) ? 'qualification wording'
        : matched.length !== 1 || matched[0].location !== id ? 'wrong employer or duty'
        : !confirmedDutyText(matched[0].term) || /\b(owned|led|spearheaded|managed|directed)\b/i.test(b.text) ? 'unconfirmed scope'
        : a.requirements.some(r => r.group !== 'A' && !mine.includes(r) && containsTermRaw(b.text, r.term)) ? 'unapproved requirement'
        : /\b(I|my|me)\b/.test(b.text) ? 'first person'
        : written.some(o => !o.isNew && ownShare(b.text, o.text, []) >= 0.75) ? 'repeats a line' : null
      if (why) { droppedNew.push(why); caught.push(`new_point_dropped@${key}`) }
      else { accepted++; b.text = confirmedDutyText(matched[0].term)! }
      return !why
    })
    if (keptOriginal || !rewritten.length) return { id, bullets: [...original, ...newOk], keptOriginal: true, droppedNew }
    // Keep the model's order; drop rejected new points.
    const okSet = new Set(newOk)
    const final = written.filter((b) => !b.isNew || okSet.has(b)).map((b) => ({ ...b, text: trimFiller(b.text, source, allTerms) }))
    const { restored, contradictsExclusion } = restoreRoleStatements(
      original.map(b => b.text),
      final.filter(b => !b.isNew).map(b => b.text),
    )
    if (contradictsExclusion) {
      caught.push(`excluded_claim@${key}`)
      return { id, bullets: [...original, ...newOk], keptOriginal: true, droppedNew }
    }
    if (restored.length) caught.push(`fact_restored@${key}`)
    return { id, bullets: [...final, ...restored.map(text => ({ text, isNew: false }))], keptOriginal, droppedNew }
  })

  // ---- skills: reorder only
  const names = (profile.skills ?? []).map((s) => s.name)
  const order = Array.isArray(raw.skills_order) ? (raw.skills_order as unknown[]).map(String).filter((n) => names.includes(n)) : []
  const skillsOrder = order.length === names.length && new Set(order).size === names.length ? order : names

  const finalText = summaryKeptOriginal ? profile.professional_summary ?? "" : finalSummary
  const destuffed = trimStuffedTails(jobs, finalText, names, allTerms, (id) => entrySourceText(profile.work_experience.find((e) => e.id === id)!))
  if (destuffed.cut) caught.push(`stuffed_tail_cut x${destuffed.cut}`)

  // Review the FINAL rewritten text, after new-point normalization and filler trimming.
  // Suggestions stay separate and pending; they can never justify claims in the base CV.
  const unsupported = await reviewCvClaims(profile, finalText, destuffed.jobs.map(j => ({ id: j.id, bullets: j.bullets.filter(b => !b.isNew).map(b => b.text) })), route)
  for (const owner of unsupported) caught.push(`unsupported_claim@${owner === 'summary' ? 'summary' : 'job'}`)
  const reviewedJobs = destuffed.jobs.map(j => unsupported.has(j.id) ? {
    ...j,
    keptOriginal: true,
    bullets: [...(profile.work_experience.find(e => e.id === j.id)?.highlights ?? []).map(text => ({ text, isNew: false })), ...j.bullets.filter(b => b.isNew)],
  } : j)
  const reviewedSummaryKept = summaryKeptOriginal || unsupported.has('summary')
  return {
    level,
    summary: reviewedSummaryKept ? profile.professional_summary ?? '' : finalText,
    summaryKeptOriginal: reviewedSummaryKept,
    summaryAdded: [],
    jobs: reviewedJobs,
    skillsOrder,
    ms: Date.now() - t0,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    caught,
  }
}

/** The analysis as a JobTargetProfile, so the production match score can read it. */
export function targetFromAnalysis(a: AnalysisV3, targetTitle: string, mode: 'job_description' | 'target_title_only'): JobTargetProfile {
  const kindMap: Record<string, KeywordKind> = { licence: 'certification', experience_years: 'domain', equipment: 'skill', standard: 'tool' }
  return {
    version: 1,
    mode,
    scoring_version: 'match-v2',
    education_evidence_version: 3,
    duty_evidence_version: 1,
    screening_as_of: new Date().toISOString(),
    screening_evidence_version: 2,
    screening_requirements: a.requirements.filter(r => FIXED_KINDS.has(r.kind) && r.kind !== 'work_status').map(r => ({
      term:r.term, importance:r.importance, kind:r.kind,
      status:r.educationAssessment?.status ?? r.experienceAssessment?.status ?? (r.group === 'A' ? 'met' as const : 'unknown' as const),
      ...(r.educationAssessment ? { evidence_reason:r.educationAssessment.reason, profile_evidence:r.educationAssessment.evidence ?? undefined } : {}),
      ...(r.kind === 'experience_years' && r.group === 'U' ? (r.experienceAssessment?.scopeUnconfirmed
        ? { evidence_reason:'experience_scope_unconfirmed' }
        : { uncertainty_reason:'insufficient_date_precision' as const }) : {}),
      ...(r.experienceAssessment?.source?.quote ? { profile_evidence:r.experienceAssessment.source.quote.slice(0,320) } : {}),
      ...(r.experienceAssessment?.source && (r.experienceAssessment.minimumYears ?? 0) > 0 ? {supported_experience_years:r.experienceAssessment.minimumYears!} : {}),
    })),
    job_title: targetTitle,
    title_variants: [],
    seniority: null,
    keywords: a.requirements.filter((r) => !['experience_years','work_status'].includes(r.kind) && !r.scopeReview).map((r) => ({ term: r.term, aliases: [], importance: r.importance, kind: (kindMap[r.kind] ?? r.kind) as KeywordKind, ...(r.coverageFacet ? { coverage_facet:true as const } : {}) })),
    structured: null,
  }
}
