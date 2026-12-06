import { sameEvidenceWording } from './evidenceCopy'
import type { EvidenceStatus, JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'

const BADGES: Record<EvidenceStatus, { label: string; style: string }> = {
  supported: { label: 'In your profile', style: 'bg-teal-soft text-teal' },
  related: { label: 'Related experience', style: 'bg-teal-soft text-ink' },
  ask: { label: 'Needs confirmation', style: 'bg-canvas text-ink' },
  gap: { label: 'Not shown in your profile', style: 'bg-canvas text-ink' },
  unknown: { label: 'Needs a check', style: 'bg-canvas text-ink' },
}

export function JobEvidenceMap({ rows }: { rows: JobEvidenceRow[] }) {
  if (!rows.length) return null
  return (
    <details className="rounded-ctl border border-line bg-white p-3 text-ink">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 type-helper font-semibold">Job match details</summary>
      <p className="mb-3 type-helper text-ink-soft">Job requirements and the evidence in your Career Profile.</p>
      <ul className="grid gap-2">
        {rows.map(row => <li key={row.term} className="min-w-0 break-words rounded-ctl border border-line p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-helper font-semibold">{row.term}</h3>
            <span className={`rounded-full px-2 py-1 type-caption ${BADGES[row.status].style}`}>{row.workStatusReview ? 'Check work eligibility' : row.scopeReview ? 'Check full scope' : row.employerReview ? 'Employer to confirm' : BADGES[row.status].label}</span>
          </div>
          {!sameEvidenceWording(row.term,row.advert) ? <details className="mt-1 type-helper text-ink-soft">
            <summary className="min-h-9 cursor-pointer">View advert wording</summary><p>{row.advert}</p>
          </details> : null}
          {row.source ? <p className="mt-1 type-helper text-ink-soft"><strong className="text-ink">{row.status === 'ask' || row.status === 'related' ? 'Related experience · ' : ''}{row.source.label}:</strong> {row.source.quote}</p> : null}
        </li>)}
      </ul>
    </details>
  )
}
