import type { ScreeningRequirement } from '@/lib/optimizer/types'
import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'
import { EvidenceSuggestion } from './EvidenceSuggestion'
import { sameEvidenceWording } from './evidenceCopy'

export interface GapDecisionOption {
  id: string
  term: string
  importance: 'must' | 'nice'
  kind: 'skill' | 'duty'
  roleLabel?: string
  sourceQuote?: string | null
  checked: boolean
  onChange: (checked: boolean) => void
}

interface GapDecisionInputs {
  screening?: readonly ScreeningRequirement[]
  evidence?: readonly JobEvidenceRow[]
  options?: readonly GapDecisionOption[]
}

export interface GapDecision {
  id: string
  term: string
  importance: 'must' | 'nice'
  screening?: ScreeningRequirement
  evidence?: JobEvidenceRow
  option?: GapDecisionOption
}

const keyOf = (term: string) => term.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!:;,]+$/g, '').trim()
const GAP_LIMIT = 3

function rank(row: GapDecision): number {
  if (row.screening ? row.screening.status === 'met' : row.evidence?.status === 'supported') return 6
  if (row.importance === 'must') return row.screening || row.evidence?.workStatusReview ? 0 : row.option ? 1 : 2
  return row.screening ? 3 : row.option ? 4 : 5
}

function classifyGapDecisions({ screening = [], evidence = [], options = [] }: GapDecisionInputs): GapDecision[] {
  const rows: GapDecision[] = []
  const screeningTerms = new Set(screening.map(row => keyOf(row.term)))
  const evidenceFor = new Map(evidence.map(row => [keyOf(row.term), row]))
  const attachedTerms = new Set<string>()
  const seenScreening = new Set<string>()
  for (const row of screening) {
    const key = keyOf(row.term)
    if (!key || seenScreening.has(key)) continue
    seenScreening.add(key)
    rows.push({ id: 'screening:' + key, term: row.term, importance: row.importance, screening: row, evidence: evidenceFor.get(key) })
  }
  for (const option of options) {
    const key = keyOf(option.term)
    const row = evidenceFor.get(key)
    // Only the app's eligible choices can become checkboxes. A screening
    // result or (even related) recorded qualification is not an option.
    if (!key || screeningTerms.has(key) || row?.employerReview || row?.scopeReview || row?.workStatusReview || row?.status === 'supported') continue
    attachedTerms.add(key)
    rows.push({ id: option.kind + ':' + option.id, term: option.term, importance: row?.importance === 'must' || option.importance === 'must' ? 'must' : 'nice', option, evidence: row })
  }
  for (const row of evidence) {
    const key = keyOf(row.term)
    if (!key || screeningTerms.has(key) || attachedTerms.has(key)) continue
    attachedTerms.add(key)
    rows.push({ id: 'evidence:' + key, term: row.term, importance: row.importance, evidence: row })
  }
  return rows.sort((a, b) => rank(a) - rank(b))
}

/** Hides duplicate duties by term in the priority view only; separate role choices
 * remain available to the user in the opt-in detail lists. */
function priorityRows(all: readonly GapDecision[]): GapDecision[] {
  const shown = new Set<string>()
  const priority: GapDecision[] = []
  for (const row of all) {
    const key = keyOf(row.term)
    if (rank(row) === 6 || shown.has(key)) continue
    shown.add(key)
    priority.push(row)
    if (priority.length === GAP_LIMIT) break
  }
  return priority
}

export function getPriorityGapDecisions(inputs: GapDecisionInputs): GapDecision[] {
  return priorityRows(classifyGapDecisions(inputs))
}

export function priorityGapOptionIds(inputs: GapDecisionInputs): ReadonlySet<string> {
  return new Set(getPriorityGapDecisions(inputs).flatMap(row => row.option ? [row.option.id] : []))
}

function decisionCopy({ screening, evidence }: GapDecision): { status: string; handle: string; tone: keyof typeof tones } {
  if (evidence?.workStatusReview) {
    return { status: 'Check work eligibility', handle: /\b(?:or|either)\b/i.test(evidence.advert)
      ? 'Check which of the employer’s alternatives applies to you before you apply.'
      : 'Confirm this work-status requirement with the employer before you apply.', tone: 'amber' }
  }
  if (screening?.status === 'met' || !screening && evidence?.status === 'supported') {
    return { status: 'In your profile', handle: 'We’ll use what you’ve recorded without changing the underlying fact.', tone: 'teal' }
  }
  if (screening?.evidence_reason === 'employer_equivalence' || evidence?.employerReview) {
    return { status: 'Employer to confirm', handle: 'We’ll keep your recorded qualification as written. Ask the employer if they accept it.', tone: 'amber' }
  }
  if (screening?.uncertainty_reason === 'insufficient_date_precision' || screening?.evidence_reason === 'experience_scope_unconfirmed') {
    return { status: 'Experience needs a check', handle: screening.supported_experience_years
      ? 'At least ' + screening.supported_experience_years + ' years shown in roles that meet this scope. Other relevant work may need more detail.'
      : 'Only time in roles that show the full required scope counts. Other relevant work may need more detail.', tone: 'amber' }
  }
  if (screening?.evidence_reason === 'credential_validity_unconfirmed') {
    return { status: 'Confirm it’s current', handle: 'The credential is recorded. We won’t assume it’s still valid.', tone: 'amber' }
  }
  if (screening?.evidence_reason === 'ambiguous_requirement' || evidence?.scopeReview) {
    return { status: 'Check the exact requirement', handle: 'We’ll keep the recorded facts and leave this requirement unclaimed.', tone: 'amber' }
  }
  if (screening?.status === 'unmet' && screening.evidence_reason !== 'no_degree_record' && screening.evidence_reason !== 'credential_not_shown' && screening.evidence_reason !== 'missing_specialization') {
    return { status: 'Not met from recorded details', handle: screening.supported_experience_years
      ? 'At least ' + screening.supported_experience_years + ' years shown in roles that meet this scope. That does not yet establish the required duration.'
      : 'We’ll leave this requirement unclaimed, even if other parts match well.', tone: 'slate' }
  }
  if (evidence?.status === 'related' || evidence?.status === 'ask' || evidence?.status === 'unknown') {
    return { status: evidence.source ? 'Related evidence only' : 'Needs a check', handle: 'We’ll keep your documented experience and leave this requirement unclaimed.', tone: 'amber' }
  }
  return { status: 'Not shown in your profile', handle: 'We’ll leave it out rather than add an unsupported claim.', tone: 'slate' }
}

const tones = {
  teal: 'bg-teal-100 text-teal-900',
  amber: 'bg-amber-100 text-amber-950',
  slate: 'bg-slate-100 text-slate-800',
}

function plainExcerpt(source: string, length = 180) {
  const clean = source.replace(/\s+/g, ' ').trim()
  if (clean.length <= length) return clean
  const small = clean.slice(0, length)
  const space = small.lastIndexOf(' ')
  return (space > length / 2 ? small.slice(0, space) : small) + '…'
}

function ReadOnlyDecision({ row }: { row: GapDecision }) {
  const copy = decisionCopy(row)
  const source = row.screening?.profile_evidence
    ? { label: 'Recorded in your profile', quote: row.screening.profile_evidence }
    : row.evidence?.source
  const evidenceText = source?.quote ? plainExcerpt(source.quote) : null
  const termWords = row.evidence?.advert
  const section = row.screening && row.screening.status !== 'met' && !row.evidence?.employerReview
    ? row.screening.kind === 'certification' ? 'certifications' :
      row.screening.kind === 'licence' ? 'license' :
      row.screening.kind === 'experience_years' ? 'work_experience' : null
    : null
  return (
    <article data-gap-decision data-gap-choice="read-only" data-workspace-light className="min-w-0 rounded-card border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <h3 className="min-w-0 break-words type-helper font-semibold text-ink">{row.term}</h3>
        <span data-gap-requirement className="rounded-full bg-blue-50 px-2 py-0.5 type-caption font-medium text-blue-900">{row.importance === 'must' ? 'Required by this job' : 'Preferred by this job'}</span>
      </div>
      <p className="mt-2 min-w-0 break-words type-helper text-ink-soft">
        {evidenceText && source ? <><strong className="text-ink">{source.label}:</strong> “{evidenceText}”</> : 'No exact supporting detail is recorded.'}
      </p>
      <div className="mt-2 space-y-1">
        <span data-gap-status className={`rounded-full px-2 py-0.5 type-caption font-medium ${tones[copy.tone]}`}>{copy.status}</span>
        <p className="break-words type-helper text-ink-soft">{copy.handle}</p>
      </div>
      {section ? <a className="mt-1 inline-flex min-h-11 items-center type-helper font-semibold text-teal underline underline-offset-2" href={`/profile#saved-sec_${section}`}>Check the details in your Career Profile</a> : null}
      {termWords && !sameEvidenceWording(row.term, termWords) ? <details className="mt-1">
        <summary className="min-h-9 cursor-pointer py-1 type-helper font-medium text-ink">View advert wording</summary>
        <p className="break-words rounded-md bg-blue-50 p-2 type-helper text-ink">{termWords}</p>
      </details> : null}
    </article>
  )
}

export function GapDecisionPlan(inputs: GapDecisionInputs) {
  const all = classifyGapDecisions(inputs)
  const top = priorityRows(all)
  const topIds = new Set(top.map(row => row.id))
  const detail = all.filter(row => !row.option && !topIds.has(row.id))
  if (!top.length && !detail.length) return null
  return (
    <section data-gap-decision-plan data-workspace-light aria-label="Before you optimize" className="min-w-0 space-y-3 rounded-card border border-slate-200 bg-slate-50 p-3 text-ink sm:p-4">
      {top.length ? <div className="space-y-3">
        <div>
          <h2 className="type-label font-semibold text-ink">Review before you optimize</h2>
          <p className="mt-1 type-helper text-ink-soft">Start with what matters most for this job. Unchecked suggestions stay out of your résumé.</p>
        </div>
        <div className="grid min-w-0 gap-2.5">
          {top.map(row => row.option
            ? <div key={row.id} data-gap-decision data-gap-choice="confirm" className="min-w-0">
              <EvidenceSuggestion term={row.term} importance={row.importance} kind={row.option.kind} evidence={row.evidence}
                sourceQuote={row.option.sourceQuote} roleLabel={row.option.roleLabel} checked={row.option.checked} onChange={row.option.onChange} />
            </div>
            : <ReadOnlyDecision key={row.id} row={row} />)}
        </div>
      </div> : null}
      {detail.length ? <details data-gap-decision-details className="rounded-ctl border border-slate-200 bg-white px-3">
        <summary className="min-h-11 cursor-pointer py-2.5 type-helper font-semibold text-ink">View more job requirements{detail.length > 1 ? ` (${detail.length})` : ''}</summary>
        <div className="grid min-w-0 gap-2 pb-3">{detail.map(row => <ReadOnlyDecision key={row.id} row={row} />)}</div>
      </details> : null}
    </section>
  )
}
