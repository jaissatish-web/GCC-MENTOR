import { operatorProjectQuote, operatorScope } from './v3/scopeEvidence'
import { controlledRequirementEvidence, directRequirementEvidence, recordedFacet } from './v3/requirementFacets'
import { dateBounds } from '@/lib/profileDatePrecision'
/** Job-specific application score. Pure, client/server identical; historical targets retain match-v1. */
import type { ScoreDocument } from './score'
import type { JobTargetProfile, KeywordCredit, MatchScore, QualityCheck, ScoreV2Bucket, ScoreV2Part, ScreeningRequirement, TargetKeyword } from './types'
import { containsTerm, containsTermInSentence, prepare, wordCount } from './text'
import { inflectedDutyEvidence, positiveStatements } from './v3/claimChecks'
import { experienceRequirementMet } from './experienceMet'
import { assessEducationLines } from './v3/educationEvidence'

export const SCORE_V2_VERSION = 'match-v2-date-precision'
export const SCORE_V2_WEIGHTS = { quality: 25, presentation: 10, screening: 10, skills: 30, responsibilities: 20, supporting: 5 } as const

/** Bound checks invalidate on any text, section, ordering or contact change. Not an authentication token. */
export function scoreDocumentSignature(doc: ScoreDocument): string {
  return documentSignature(doc, true)
}

function documentSignature(doc: ScoreDocument, stable: boolean): string {
  const fields = [doc.headline, doc.summary, doc.experience, doc.skills, doc.certifications, doc.education, doc.additional, doc.hasEmail, doc.hasPhone]
  const raw = stable ? JSON.stringify(fields, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
  }) : JSON.stringify(fields)
  let a = 2166136261, b = 2246822507
  for (let i = 0; i < raw.length; i++) {
    a = Math.imul(a ^ raw.charCodeAt(i), 16777619)
    b = Math.imul(b ^ raw.charCodeAt(i), 3266489909)
  }
  return `${stable ? 'v2c' : 'v2'}:${raw.length}:${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`
}

const weight = (k: { importance: string }) => k.importance === 'must' ? 3 : 1
const fixed = (k: TargetKeyword) => k.kind === 'education' || k.kind === 'certification'
const bucket = (k: TargetKeyword): 'skills' | 'responsibilities' | 'supporting' => k.kind === 'skill' || k.kind === 'tool' ? 'skills' : k.kind === 'responsibility' ? 'responsibilities' : 'supporting'
const identity = (s: string) => prepare(s).joined.trim()
const precedence = (k: TargetKeyword) => fixed(k) ? 4 : bucket(k) === 'skills' ? 3 : bucket(k) === 'responsibilities' ? 2 : 1

/** Equivalent terms belong to one primary bucket, even if analysis duplicated them across kinds. */
export function uniqueScoredRequirements(keywords: readonly TargetKeyword[]): TargetKeyword[] {
  const rows: TargetKeyword[] = []
  for (const k of keywords) {
    if (!k.term?.trim()) continue
    const aliases = Array.isArray(k.aliases) ? k.aliases : []
    const names = new Set([k.term, ...aliases].map(identity).filter(Boolean))
    const hits = rows.filter(r => [r.term, ...r.aliases].some(n => names.has(identity(n))))
    if (!hits.length) { rows.push({ ...k, aliases: [...aliases] }); continue }
    const all = [...hits, k]
    const primary = [...all].sort((a, b) => precedence(b) - precedence(a))[0]
    const merged: TargetKeyword = { ...primary, importance: all.some(r => r.importance === 'must') ? 'must' : 'nice', aliases: [...new Set(all.flatMap(r => [r.term, ...(r.aliases ?? [])]))].filter(n => identity(n) !== identity(primary.term)) }
    for (const hit of hits) rows.splice(rows.indexOf(hit), 1)
    rows.push(merged)
  }
  return rows
}

function creditFor(doc: ScoreDocument, k: TargetKeyword, verifiedActionForms: boolean, evidenceVersion?: 1 | 2): KeywordCredit {
  const where: string[] = []
  const operators = evidenceVersion === 2 ? operatorScope(k.term) : null
  if (operators) {
    for (const role of doc.experience) if ([role.description ?? '', ...role.bullets].some(text => operatorProjectQuote(text, operators))) where.push(role.entryId)
    return { term:k.term, importance:k.importance, kind:k.kind, credit:where.length ? 1 : 0, where }
  }
  if (evidenceVersion && controlledRequirementEvidence(k.term)) {
    const duty = k.kind === 'responsibility'
    for (const role of doc.experience) if ([role.source?.description ?? '', ...role.bullets].some(text => directRequirementEvidence(text, k.term, duty))) where.push(role.entryId)
    if (!duty && doc.skills.some(text => directRequirementEvidence(text, k.term, false))) where.push('skills')
    return { term:k.term, importance:k.importance, kind:k.kind, credit:where.length ? 1 : 0, where }
  }
  if (k.coverage_facet) {
    const duty = k.kind === 'responsibility'
    for (const role of doc.experience) if (role.bullets.some(text=>recordedFacet(text,k.term,duty))) where.push(role.entryId)
    if (!duty && doc.skills.some(text=>recordedFacet(text,k.term,false))) where.push('skills')
    return { term:k.term, importance:k.importance, kind:k.kind, credit:where.length ? 1 : 0, where }
  }
  const exact = (text: string) => containsTerm(prepare(positiveStatements(text)), k.term, k.aliases) || (verifiedActionForms && k.kind === 'responsibility' && inflectedDutyEvidence(text, k.term))
  const loose = (text: string) => containsTermInSentence(positiveStatements(text), k.term, k.aliases)
  let roleCredit = 0
  for (const role of doc.experience) {
    const credit = role.bullets.some(exact) ? 1 : role.bullets.some(loose) ? 0.8 : 0
    if (credit) where.push(role.entryId)
    roleCredit = Math.max(roleCredit, credit)
  }
  const summaryCredit = exact(doc.summary) ? 1 : loose(doc.summary) ? 0.8 : 0
  if (summaryCredit) where.push('summary')
  const listed = [...doc.skills, ...doc.additional].some(t => exact(t) || loose(t))
  if (listed) where.push('skills')
  // Responsibilities earn full credit only from described work, not a list or summary claim.
  const credit = k.kind === 'responsibility'
    ? Math.max(roleCredit, summaryCredit ? 0.5 : 0, listed ? 0.25 : 0)
    : Math.max(roleCredit, summaryCredit, listed ? 1 : 0)
  return { term: k.term, importance: k.importance, kind: k.kind, credit, where }
}

/** Read a named credential only from a rendered credential row. Applicant
 * wording can prove the recorded name, not present regulatory validity. */
export function assessScreeningCredential(
  lines: readonly string[],
  term: string,
  aliases: string[] = [],
): { status: 'met' | 'unknown'; reason: string } {
  const requiresValidity = /\b(?:valid|current|active|unexpired|in[ -]date)\b/i.test(term)
  const certificateTerm = (value: string) => value.replace(/^(?:must (?:hold|have|possess)|holding|hold)\s+/i, '')
    .replace(/\b(?:required|mandatory|preferred|valid|current|active|unexpired|in[ -]date|certifications?|certificates?|certified|credentials?|licen[cs]es?)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim()
  const alternatives = term.replace(/^\s*either\s+/i, '').split(/\s+or\s+/i).map(certificateTerm)
    .filter(value => value.length >= 2 && !/^(?:any equivalent|equivalent|its equivalent|an equivalent)$/i.test(value))
  const positiveRows = lines.map(positiveStatements)
    .filter(line => line && !/\b(?:no|not|never|without|expired|revoked|suspended|lapsed|unconfirmed|pending|pursuing|studying|training|awaiting)\b/i.test(line))
  const shown = alternatives.some(value => positiveRows.some(line => containsTerm(prepare(line), value, alternatives.length === 1 ? aliases.map(certificateTerm).filter(alias => alias.length >= 2) : [])))
  return shown
    ? requiresValidity ? { status: 'unknown', reason: 'credential_validity_unconfirmed' } : { status: 'met', reason: 'recorded_credential' }
    : { status: 'unknown', reason: 'credential_not_shown' }
}

function part(max: number, score: number, applicable = true): ScoreV2Part {
  const bounded = Math.max(0, Math.min(100, score))
  return { max, weight: applicable ? max : 0, score: rounded(bounded), points: applicable ? rounded(max * bounded / 100) : 0, applicable }
}
const rounded = (n: number) => Math.round(n * 100) / 100
function coveragePart(max: number, credits: KeywordCredit[]): ScoreV2Part {
  const den = credits.reduce((n, c) => n + weight(c), 0)
  const p = part(max, den ? 100 * credits.reduce((n, c) => n + weight(c) * c.credit, 0) / den : 0, den > 0)
  return { ...p, matched: credits.filter(c => c.credit >= 0.8).length, total: credits.length, requiredMatched: credits.filter(c => c.importance === 'must' && c.credit >= 0.8).length, requiredTotal: credits.filter(c => c.importance === 'must').length }
}

function quality(doc: ScoreDocument, target: JobTargetProfile): { points: number; checks: QualityCheck[] } {
  const review = target.quality_reviews?.[scoreDocumentSignature(doc)] ?? target.quality_reviews?.[documentSignature(doc, false)]
  const bullets = doc.experience.flatMap(e => e.bullets).filter(b => b.trim())
  const content = [doc.summary, ...bullets, ...doc.skills].join(' ')
  const readable = !!content.trim() && !/[\uFFFD\u0000]/.test(content)
  const sections = [doc.hasEmail && doc.hasPhone, wordCount(doc.summary) >= 15, doc.skills.length > 0, doc.experience.some(e => e.bullets.some(b => b.trim())), doc.education.length > 0]
  const goodLength = bullets.filter(b => wordCount(b) >= 6 && wordCount(b) <= 40).length
  const unique = new Set(bullets.map(b => identity(b))).size
  const noFirstPerson = bullets.filter(b => !/\b(I|my|me|mine|myself)\b/.test(b)).length
  const consistency = bullets.length ? 5 * ((goodLength / bullets.length) + (unique / bullets.length) + (noFirstPerson / bullets.length)) / 3 : 0
  const checks: QualityCheck[] = [
    { id: 'readable_text', label: 'Structured text readability', status: readable ? 'passed' : 'issues', points: readable ? 4 : 0, max: 4 },
    { id: 'export_readability', label: 'Word export readability (PDF not checked)', status: review?.exportReadability === 'passed' ? 'passed' : review?.exportReadability === 'failed' ? 'issues' : 'pending', points: review?.exportReadability === 'passed' ? 4 : 0, max: 4 },
    { id: 'grammar', label: 'Grammar and spelling review', details: (review?.grammarIssues ?? []).map(issue => `${issue.excerpt} — ${issue.reason}`), status: review?.grammar === 'passed' ? 'passed' : review?.grammar === 'issues' ? 'issues' : 'pending', points: review?.grammar === 'passed' ? 7 : 0, max: 7 },
    { id: 'structure', label: 'Resume structure and contact details', status: sections.every(Boolean) ? 'passed' : 'issues', points: sections.filter(Boolean).length, max: 5 },
    { id: 'consistency', label: 'Bullet readability and consistency', status: consistency >= 4.99 ? 'passed' : 'issues', points: rounded(consistency), max: 5 },
  ]
  return { points: checks.reduce((n, c) => n + c.points, 0), checks }
}

/** Presentation rewards actual role evidence and organisation; a copied target headline earns nothing. */
function presentation(doc: ScoreDocument, target: JobTargetProfile): number {
  const titleWords = new Set(prepare(target.job_title).stems.filter(s => s.length > 2))
  let roleFit = 0
  for (const r of doc.experience) {
    const words = new Set(prepare(positiveStatements(r.role)).stems)
    roleFit = Math.max(roleFit, titleWords.size ? [...titleWords].filter(w => words.has(w)).length / titleWords.size : 0)
  }
  const summaryText = positiveStatements(doc.summary)
  const summaryLength = wordCount(summaryText)
  const summaryReadable = summaryLength >= 25 && summaryLength <= 120
  const summaryHasRealRole = doc.experience.some(r => prepare(positiveStatements(r.role)).stems.filter(w => w.length > 2).some(w => prepare(summaryText).stems.includes(w)))
  // Arrangement is a clear action-led opening, not another award for a JD keyword.
  const action = /^(?:led|lead|managed?|supervised?|performed?|conducted?|supported?|prepared?|coordinated?|maintained?|developed?|implemented?|designed?|delivered?|commissioned?|tested?|reviewed?|operated?|built|created?|handled?|monitored?|assisted?|installed?|inspected?|resolved?|improved?|achieved?)\b/i
  const ordered = doc.experience.some(r => r.bullets.length > 0 && action.test(positiveStatements(r.bullets[0]).trim()) && wordCount(positiveStatements(r.bullets[0])) >= 6)
  return 4 * roleFit + (summaryReadable ? 2 : 0) + (summaryHasRealRole ? 2 : 0) + (ordered ? 2 : 0)
}

function screening(doc: ScoreDocument, target: JobTargetProfile, keywords: TargetKeyword[]): ScreeningRequirement[] {
  const input = target.screening_requirements ?? keywords.filter(fixed).map(k => ({ term: k.term, importance: k.importance, kind: k.kind, status: 'unknown' as const }))
  const rows = new Map<string, ScreeningRequirement>()
  for (let r of input) {
    if (!r.term?.trim()) continue
    const key = identity(r.term)
    const prior = rows.get(key)
    if (prior) {
      rows.set(key, { ...prior, importance: prior.importance === 'must' || r.importance === 'must' ? 'must' : 'nice', status: prior.status === r.status ? r.status : 'unknown' })
      continue
    }
    let status = r.status
    if (r.kind === 'experience_years') {
      if (doc.experience.length === 0) status = 'unknown'
      else if (target.screening_as_of && Number.isFinite(new Date(target.screening_as_of).getTime()) && doc.experience.some(e => e.source)) {
        // Rendered entries, never the unchanged master-profile history. Bare
        // ScoreDocument fixtures with no metadata retain their assessed status.
        const sourced = doc.experience.filter(e => e.source).map(e => ({ ...e.source!, role: positiveStatements(e.role), description: target.screening_evidence_version === 1 ? positiveStatements(e.source!.description ?? '') : target.screening_evidence_version === 2 ? positiveStatements(e.description ?? '') : '', highlights: e.bullets.map(positiveStatements).filter(Boolean) }))
        const asOf = new Date(target.screening_as_of)
        const dateValue = (value: string | null | undefined): number | null => {
          const match = value && /^(\d{4})(?:-(0[1-9]|1[0-2]))?(?:-(0[1-9]|[12]\d|3[01]))?$/.exec(value)
          if (!match) return null
          const year = Number(match[1]), month = Number(match[2] ?? 1), day = Number(match[3] ?? 1)
          const time = Date.UTC(year, month - 1, day), date = new Date(time)
          return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null
        }
        const dated = sourced.filter(e => {
          const start = dateValue(e.start_date), end = e.end_date === null ? asOf.getTime() : dateValue(e.end_date)
          return start !== null && end !== null && !e.end_date_unconfirmed && start <= end && start <= asOf.getTime()
        })
        const incomplete = dated.length !== doc.experience.length
        // The shared year helper reads local calendar fields; construct those
        // from the frozen UTC date so month boundaries agree in every timezone.
        const arithmeticDate = new Date(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate(), 12)
        const eligible = sourced.filter(role => { const start = dateBounds(role.start_date, role.start_date_precision); return !start || Date.parse(start.min) <= asOf.getTime() })
        const assessed = experienceRequirementMet({ work_experience: eligible }, r.term, arithmeticDate, target.screening_evidence_version)
        status = assessed.status === 'unknown' ? 'unknown' : assessed.ok ? 'met' : incomplete ? 'unknown' : 'unmet'
        r = { ...r, uncertainty_reason: assessed.status === 'unknown' && !assessed.scopeUnconfirmed ? 'insufficient_date_precision' : undefined, evidence_reason: assessed.scopeUnconfirmed ? 'experience_scope_unconfirmed' : undefined,
          ...(target.screening_evidence_version === 2 ? { profile_evidence:assessed.source?.quote.slice(0,320),
            supported_experience_years:assessed.source && (assessed.minimumYears ?? 0) > 0 ? assessed.minimumYears! : undefined } : {}) }
      }
    }
    if (r.kind === 'education' && target.education_evidence_version) {
      const assessed = assessEducationLines(doc.education, r.term, target.education_evidence_version >= 2, target.education_evidence_version >= 3)
      status = assessed.status
      r = { ...r, evidence_reason: assessed.reason, profile_evidence: assessed.evidence ?? undefined }
    } else if (target.screening_evidence_version && (r.kind === 'certification' || r.kind === 'licence')) {
      const k = keywords.find(k => identity(k.term) === key)
      const assessed = assessScreeningCredential(doc.certifications, r.term, k?.aliases ?? [])
      status = assessed.status === 'unknown' && assessed.reason === 'credential_not_shown' && status === 'unmet' ? 'unmet' : assessed.status
      r = { ...r, evidence_reason: assessed.reason }
    } else if (r.kind === 'education' || r.kind === 'certification' || r.kind === 'licence') {
      const lines = r.kind === 'education' ? doc.education : doc.certifications
      const k = keywords.find(k => identity(k.term) === key)
      const bare = r.kind === 'education' ? r.term : r.term.replace(/\b(certifications?|certificates?|certified|credentials?|licen[cs]es?)\b/gi, ' ').replace(/\s+/g, ' ').trim()
      const shown = lines.some(line => containsTermInSentence(positiveStatements(line), r.term, k?.aliases ?? []) || (bare.length >= 2 && containsTermInSentence(positiveStatements(line), bare, k?.aliases ?? [])))
      if (status === 'met' && !shown) status = 'unknown'
      else if (status === 'unknown' && shown) status = 'met'
    }
    rows.set(key, { ...r, status })
  }
  return [...rows.values()]
}

export function scoreResumeV2(doc: ScoreDocument, target: JobTargetProfile): MatchScore {
  const unique = uniqueScoredRequirements(target.keywords)
  const requirements = unique.filter(k => !fixed(k))
  const credits = requirements.map(k => creditFor(doc, k, target.duty_evidence_version === 1, target.screening_evidence_version))
  const q = quality(doc, target)
  const screen = screening(doc, target, unique)
  const durationPending = screen.some(r => r.uncertainty_reason === 'insufficient_date_precision')
  const screenDen = screen.reduce((n, r) => n + weight(r), 0)
  const breakdown: Record<ScoreV2Bucket, ScoreV2Part> = {
    quality: part(25, q.points / 25 * 100),
    presentation: part(10, presentation(doc, target) * 10),
    screening: durationPending ? {max: 10, weight: 10, score: null, points: null, applicable: true} : part(10, screenDen ? 100 * screen.filter(r => r.status === 'met').reduce((n, r) => n + weight(r), 0) / screenDen : 0, screenDen > 0),
    skills: coveragePart(30, credits.filter(c => c.kind === 'skill' || c.kind === 'tool')),
    responsibilities: coveragePart(20, credits.filter(c => c.kind === 'responsibility')),
    supporting: coveragePart(5, credits.filter(c => c.kind === 'domain' || c.kind === 'soft_skill')),
  }
  const applicableMaximum = Object.values(breakdown).reduce((n, p) => n + p.weight, 0)
  const rawPoints = durationPending ? null : Object.values(breakdown).reduce((n, p) => n + (p.points as number), 0)
  const total = rawPoints === null ? null : Math.round(applicableMaximum ? 100 * rawPoints / applicableMaximum : 0)
  const keywordPoints = (breakdown.skills.points as number) + (breakdown.responsibilities.points as number) + (breakdown.supporting.points as number)
  const keywordMax = breakdown.skills.weight + breakdown.responsibilities.weight + breakdown.supporting.weight
  return {
    scoring_version: SCORE_V2_VERSION, total, assessment_status: durationPending ? 'needs_date_clarification' : 'assessed',
    // Compatibility shape: v2-aware consumers render the detailed breakdown instead.
    parts: { keywords: { score: keywordMax ? keywordPoints / keywordMax * 100 : 0, weight: keywordMax }, summary: breakdown.presentation, title: { score: 0, weight: 0 }, format: breakdown.quality, qualifications: breakdown.screening.applicable ? breakdown.screening : null },
    keywords: credits,
    v2: { breakdown, screening: screen, quality_checks: q.checks, quality_signature: scoreDocumentSignature(doc), applicableMaximum, rawPoints: rawPoints === null ? null : rounded(rawPoints), mandatoryGaps: screen.filter(r => r.importance === 'must' && r.status === 'unmet').length, mandatoryUnknown: screen.filter(r => r.importance === 'must' && r.status === 'unknown').length },
  }
}
