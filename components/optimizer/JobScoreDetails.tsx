'use client'
import type { MatchScore, ScoreV2Part, ScreeningRequirement } from '@/lib/optimizer/types'

function coverageCount(part: ScoreV2Part | undefined): string | null {
  if (!part?.applicable || part.score === null || typeof part.matched !== 'number' || typeof part.total !== 'number' || part.total <= 0) return null
  return `${part.matched}/${part.total}`
}

function screeningCopy(item: ScreeningRequirement): string {
  if (item.supported_experience_years && item.status !== 'met') return 'At least ' + item.supported_experience_years + ' years shown in roles that meet this scope; check the requested duration'
  if (item.uncertainty_reason === 'insufficient_date_precision') return 'More precise dates needed'
  switch (item.evidence_reason) {
    case 'employer_equivalence': return 'Employer to confirm degree equivalence'
    case 'ambiguous_requirement': return 'Degree requirement needs clarification'
    case 'different_specialization': case 'missing_specialization': return 'Required specialization not shown'
    case 'different_degree': case 'no_degree_record': return 'Requested degree not shown on this résumé'
    case 'experience_scope_unconfirmed': return 'Recorded wording does not establish this scope or duration'
    case 'credential_validity_unconfirmed': return 'Credential recorded; confirm it is current'
    case 'credential_not_shown': return 'Credential not shown on this résumé'
  }
  if (item.status === 'met') return item.profile_evidence ? 'Recorded as ' + item.profile_evidence : 'Supported by recorded evidence'
  if (item.status === 'unknown' && item.profile_evidence) return 'Recorded: ' + item.profile_evidence + '. Check the exact requirement.'
  return item.status === 'unknown' ? 'Not established by the résumé' : 'Not met from the recorded details'
}

export function ScreeningPriorities({ score }: { score: MatchScore }) {
  const unresolved = score.v2?.screening.filter(item => item.importance === 'must' && item.status !== 'met') ?? []
  if (!unresolved.length) return null
  return <div className="min-w-0 break-words rounded-ctl border border-gold/50 bg-gold-soft p-3 type-helper text-ink">
    <p className="font-semibold">Check before applying</p>
    <ul className="mt-2 list-disc space-y-1 pl-4">{unresolved.slice(0,3).map((item, i) => <li key={`${item.term}:${i}`}>{item.term} · {screeningCopy(item)}</li>)}</ul>
    {unresolved.length > 3 ? <p className="mt-2">See all {unresolved.length} under score details.</p> : null}
  </div>
}

/** Versioned report: mandatory screening remains visible regardless of the total. */
export function JobScoreDetails({ score, before }: { score: MatchScore; before?: MatchScore }) {
  const v2 = score.v2
  if (!v2) return null
  const unresolved = v2.screening.filter(item => item.importance === 'must' && item.status !== 'met')
  return <div className="flex min-w-0 flex-col gap-3 break-words">
    {unresolved.length ? <div role="note" className="rounded-ctl border border-gold/50 bg-gold-soft p-3 type-helper text-ink">
      <p className="font-semibold">Screening still needs attention</p>
      <p className="mt-1">A strong keyword match does not resolve these mandatory requirements.</p>
      <ul className="mt-2 list-disc space-y-1 pl-4">{unresolved.map((item, i) => <li key={`${item.term}:${i}`}>{item.term} · {screeningCopy(item)}</li>)}</ul>
    </div> : null}
    <div className="grid gap-2 sm:grid-cols-2">
      {(['skills', 'responsibilities'] as const).map(key => {
        const part = v2.breakdown[key], original = before?.v2?.breakdown[key]
        if (!part.applicable) return null
        const count = coverageCount(part)
        const previous = coverageCount(original)
        return <p key={key} className="rounded-ctl border border-line bg-canvas p-3 type-helper text-ink">
          <strong>{key === 'skills' ? 'Skills and tools covered' : 'Responsibilities covered'}</strong><span className="mt-1 block font-mono">{count ? `${previous ? `${previous} → ` : ''}${count}` : 'Coverage not assessed'}{count && part.matched === 0 ? ' · No fully matched requirements' : ''}</span>
        </p>
      })}
    </div>
    {v2.screening.length ? <details className="rounded-ctl border border-line bg-canvas p-3">
      <summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">View all screening requirements</summary>
      <ul className="space-y-1 type-helper text-ink-soft">{v2.screening.map((item, i) => <li key={`${item.term}:${i}`}>{item.term}: {screeningCopy(item)} · {item.importance === 'must' ? 'required' : 'preferred'}</li>)}</ul>
    </details> : null}
    <details className="rounded-ctl border border-line bg-canvas p-3">
      <summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">Quality checks and verification</summary>
      <ul className="space-y-2 type-helper text-ink-soft">{v2.quality_checks.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2"><span className="min-w-0 flex-1 break-words">{item.label} — {item.status === 'passed' ? 'checked' : item.status === 'pending' ? 'not checked' : 'needs review'}{item.details?.map((detail, i) => <span key={i} className="mt-1 block text-ink-soft">{detail}</span>)}</span>{item.status !== 'pending' ? <span className="font-mono">{item.points}/{item.max}</span> : null}</li>)}</ul>
      <p className="mt-2 type-helper text-ink-muted">Not checked does not mean failed. Word and PDF are separate checks.</p>
    </details>
    {v2.rawPoints !== null && v2.applicableMaximum !== 100 ? <p className="type-helper text-ink-muted">Only applicable categories are scored: {v2.rawPoints.toFixed(1)} out of {v2.applicableMaximum} is scaled to 100. Categories absent from this job are not free points.</p> : null}
    <p className="type-helper text-ink-muted">This is GCC Mentor’s application-readiness estimate for this job, not an employer ATS result or an interview guarantee.</p>
  </div>
}
