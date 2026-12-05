import type { MatchScore } from '@/lib/optimizer/types'
import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'

interface SummaryCard {
  title: string
  count: number
  terms: string[]
  tone: 'good' | 'review' | 'neutral'
}

const styles = {
  good: 'border-teal-200 bg-teal-50 text-teal-950',
  review: 'border-amber-200 bg-amber-50 text-amber-950',
  neutral: 'border-slate-200 bg-slate-50 text-slate-900',
}

function FitCards({ cards }: { cards: SummaryCard[] }) {
  if (!cards.some(card => card.count > 0)) return null
  return <dl aria-label="Job fit at a glance" className="grid min-w-0 gap-2 sm:grid-cols-3" data-job-fit-summary>
    {cards.map(card => <div key={card.title} className={`min-w-0 rounded-ctl border p-3 ${styles[card.tone]}`}>
      <dt className="type-caption font-medium">{card.title}</dt>
      <dd className="mt-1 font-mono type-label font-semibold">{card.count}</dd>
      {card.terms.length ? <dd className="mt-1 break-words type-helper">{card.terms.slice(0, 2).map(term => term.length > 65 ? term.slice(0, 62) + '…' : term).join(' · ')}</dd> : null}
    </div>)}
  </dl>
}

export function ProfileFitSummary({ rows }: { rows: readonly JobEvidenceRow[] }) {
  const matched = rows.filter(row=>row.status==='supported')
  const review = rows.filter(row=>row.status==='ask' || row.status==='related' || row.status==='unknown')
  const gaps = rows.filter(row=>row.status==='gap')
  return <FitCards cards={[
    { title:'In your profile', count:matched.length, terms:matched.map(row=>row.term), tone:'good' },
    { title:'Needs a check', count:review.length, terms:review.filter(row=>row.question).map(row=>row.term), tone:'review' },
    { title:'Not shown', count:gaps.length, terms:[], tone:'neutral' },
  ]} />
}

/** Setup and review count the same advert rows. Screening is never duplicated as a keyword. */
export function ResumeFitSummary({ score, original = false }: { score: MatchScore; original?: boolean }) {
  const terms = score.keywords.filter(row => row.kind !== 'education' && row.kind !== 'certification')
  const rows = [
    ...terms.map(row => ({ term: row.term, status: row.credit >= 0.8 ? 'supported' : row.credit > 0 ? 'review' : 'missing' })),
    ...(score.v2?.screening ?? []).map(row => ({ term: row.term, status: row.status === 'met' ? 'supported' : row.status === 'unknown' ? 'review' : 'missing' })),
  ]
  const matched = rows.filter(row => row.status === 'supported')
  const review = rows.filter(row => row.status === 'review')
  const missing = rows.filter(row => row.status === 'missing')
  return <FitCards cards={[
    { title: original ? 'Supported in your starting résumé' : 'Supported in this résumé', count: matched.length, terms: matched.map(row=>row.term), tone:'good' },
    { title:'Needs a check', count:review.length, terms:review.map(row=>row.term), tone:'review' },
    { title:'Not shown or not met', count:missing.length, terms:[], tone:'neutral' },
  ]} />
}
