import type { ScreeningRequirement } from './types'
import type { JobEvidenceRow } from './v3/jobEvidenceMap'
import type { TailoringSuggestion } from './tailoringReview'

type Status = 'supported' | 'review' | 'gap'
type Detail = {
  term: string
  status: Status
  source: JobEvidenceRow['source']
  note?: string
  scopeNotice?: boolean
  screening?: boolean
  employerReview?: boolean
}
export type JobFitGroup = {
  id: string
  label: string
  advert: string | null
  importance: JobEvidenceRow['importance']
  status: Status
  details: Detail[]
  needsFullScopeReview?: boolean
}

const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
const keyTerm = (text: string) => normalize(text).replace(/[.!:;,]+$/g, '')

function detail(row: JobEvidenceRow, screening?: ScreeningRequirement): Detail {
  if (screening) {
    const status: Status = screening.status === 'met' ? 'supported'
      : screening.status === 'unmet' || screening.evidence_reason === 'credential_not_shown' ? 'gap' : 'review'
    return {
      term: row.term, status, screening: true,
      source: screening.profile_evidence
        ? { label: row.source?.quote === screening.profile_evidence ? row.source.label : 'Career Profile', quote: screening.profile_evidence }
        : row.source,
      note: row.employerReview ? 'The employer needs to confirm whether this related qualification is accepted.'
        : screening.evidence_reason === 'experience_scope_unconfirmed' ? 'Your profile shows related work, but does not establish the full scope and time the job asks for.'
        : screening.evidence_reason === 'credential_validity_unconfirmed' ? 'The credential is recorded, but its current validity is not confirmed.'
        : screening.uncertainty_reason === 'insufficient_date_precision' ? 'The dates saved in your profile do not establish the full time requested.'
        : status === 'gap' && row.source ? 'This is related evidence, but it does not establish the exact requirement.' : undefined,
    }
  }
  return {
    term: row.term,
    status: row.status === 'supported' ? 'supported' : row.status === 'gap' ? 'gap' : 'review',
    source: row.workStatusReview ? null : row.source,
    scopeNotice: row.scopeReview,
    employerReview: row.employerReview,
    note: row.workStatusReview ? 'Check this directly with the employer. It is not part of résumé coverage.'
      : row.employerReview ? 'The employer needs to confirm whether this related qualification is accepted.'
      : row.scopeReview ? 'Check the complete wording. One matching detail does not establish the whole requirement.'
      : row.status === 'related' || (row.status === 'ask' && row.source) ? 'Related experience, not proof of the exact requirement.'
      : undefined,
  }
}

/** Summarize exact advert excerpts for display only. Do not change score math,
 * saved analyses, evidence scope, or confirmation/selection IDs. */
export function buildJobFitReview(evidence: JobEvidenceRow[], screening: ScreeningRequirement[] = []) {
  const terms = (term: string, importance: string) => `${importance}:${keyTerm(term)}`
  const screenByTerm = new Map(screening.map(row => [terms(row.term, row.importance), row]))
  const seenScreen = new Set<string>()
  const clusters = new Map<string, JobEvidenceRow[]>()
  for (const row of evidence) {
    if (!row.term.trim() || !row.advert.trim()) continue
    const id = `${row.workStatusReview ? 'work:' : ''}${row.importance}:${normalize(row.advert)}`
    const list = clusters.get(id) ?? []
    list.push(row)
    clusters.set(id, list)
  }

  const groups: JobFitGroup[] = []
  const workChecks: JobFitGroup[] = []
  for (const [id, rows] of clusters) {
    const first = rows[0]
    const parent = rows.find(row => row.scopeReview)
    const unique = new Map<string, Detail>()
    for (const row of rows) {
      const key = terms(row.term, row.importance)
      const assessment = !row.workStatusReview && !row.scopeReview ? screenByTerm.get(key) : undefined
      if (assessment) seenScreen.add(key)
      const item = detail(row, assessment)
      // Collapse identical display lines, never conflicting facts or sources.
      unique.set(JSON.stringify(item), item)
    }
    const details = [...unique.values()]
    const status: Status = first.workStatusReview || details.some(d => d.status === 'review')
      || (details.some(d => d.status === 'supported') && details.some(d => d.status === 'gap')) ? 'review'
      : details.every(d => d.status === 'supported') ? 'supported' : 'gap'
    const displayDetails = parent && rows.some(row => !row.scopeReview) ? details.filter(d => !d.scopeNotice) : details
    const group: JobFitGroup = { id, label: parent?.term ?? (details.length === 1 ? first.term : first.advert), advert: first.advert,
      importance: first.importance, status, details: displayDetails, ...(parent && displayDetails !== details ? {needsFullScopeReview: true} : {}) }
    if (first.workStatusReview) workChecks.push(group)
    else groups.push(group)
  }

  for (const [id, row] of screenByTerm) {
    if (seenScreen.has(id)) continue
    const d = detail({term: row.term, importance: row.importance, advert: '', status: 'unknown', source: null, question:false}, row)
    groups.push({id: `screen:${id}`, label: row.term, advert: null, importance: row.importance, status:d.status, details:[d]})
  }
  const counts = { supported: 0, review: 0, gap: 0 }
  for (const group of groups) counts[group.status]++
  const strengths = groups.flatMap(g => g.details.filter(d => d.status === 'supported' && d.source)
    .map(d => ({ ...d, advert: g.advert, importance: g.importance })))
    .sort((a,b) => Number(b.importance === 'must') - Number(a.importance === 'must'))
    .filter((d, i, all) => all.findIndex(x => keyTerm(x.term) === keyTerm(d.term) && x.source?.quote === d.source?.quote && x.source?.label === d.source?.label) === i)
    .slice(0, 2)
  const openMust = groups.filter(g => g.importance === 'must' && g.status !== 'supported')
  const priority = openMust.find(g => g.details.some(d => screenByTerm.has(terms(d.term, g.importance)))) ?? openMust[0]
  return {groups, workChecks, counts, strengths, priority}
}

/** A conditional coverage preview, not a résumé quality score. An additive
 * option can resolve only an unambiguous, single-part, non-screening item.
 * Wording/placement edits can improve readability without adding coverage. */
export function estimateTailoringCoverage(groups: JobFitGroup[], suggestions: TailoringSuggestion[]) {
  if (!groups.length) return null
  const references = new Map<string, Set<string>>()
  for (const group of groups) for (const detail of group.details) {
    const term = keyTerm(detail.term)
    const ids = references.get(term) ?? new Set<string>()
    ids.add(group.id)
    references.set(term, ids)
  }
  const eligible = new Map<string, string>()
  for (const group of groups) {
    const [d] = group.details
    if (!d || !group.advert || group.details.length !== 1 || group.status === 'supported' || group.needsFullScopeReview
      || (/\b(?:and|or|plus|including)\b|[;&,/]/i.test(group.advert) && keyTerm(group.advert) !== keyTerm(d.term))
      || d.employerReview || d.screening || d.scopeNotice || references.get(keyTerm(d.term))?.size !== 1) continue
    eligible.set(keyTerm(d.term), group.id)
  }
  const baseline = groups.filter(group => group.status === 'supported').length
  const added = new Set<string>()
  for (const row of suggestions) {
    if (row.action !== 'add' || !row.requiresConfirmation || !row.requirement) continue
    const id = eligible.get(keyTerm(row.requirement))
    if (id) added.add(id)
  }
  const percent = (count: number) => Math.round(100 * count / groups.length)
  return { baseline, total: groups.length, added: added.size,
    beforePercent: percent(baseline), afterPercent: percent(baseline + added.size) }
}
