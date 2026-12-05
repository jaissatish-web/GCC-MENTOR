import type { EvidenceStatus, JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'

const BADGES: Record<EvidenceStatus, { label: string; style: string }> = {
  supported: { label: 'In your profile', style: 'bg-teal-soft text-teal' },
  related: { label: 'Related experience', style: 'bg-teal-soft text-ink' },
  ask: { label: 'Confirm only if true', style: 'bg-gold-bg text-gold-text' },
  gap: { label: 'Not shown in your profile', style: 'bg-canvas text-ink' },
  unknown: { label: 'Could not assess', style: 'bg-canvas text-ink' },
}

export function JobEvidenceMap({ rows }: { rows: JobEvidenceRow[] }) {
  if (!rows.length) return null
  const questions = rows.filter(row => row.question)
  return (
    <details className="rounded-ctl border border-line bg-white p-3 text-ink">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 type-helper font-semibold">Why your profile matches this job</summary>
      <p className="mb-3 type-helper text-ink-soft">See what the job advert asks for and where your Career Profile supports it. This is not an employer’s screening result.</p>
      {questions.length ? <div className="mb-3 rounded-ctl border border-gold-line bg-gold-bg p-3 type-helper text-ink">
        <p className="mb-1 font-semibold">Check these first</p>
        <ul className="list-inside list-disc">{questions.map(row => <li key={row.term}>{row.term}</li>)}</ul>
        <p className="mt-1">If you have this experience, use the individual suggestions available for your level. Skip anything you haven’t done.</p>
      </div> : null}
      <ul className="grid gap-2">
        {rows.map(row => <li key={row.term} className="min-w-0 break-words rounded-ctl border border-line p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-helper font-semibold">{row.term}</h3>
            <span className={`rounded-full px-2 py-1 type-caption ${BADGES[row.status].style}`}>{BADGES[row.status].label}</span>
          </div>
          <p className="mt-2 type-helper text-ink-soft"><strong className="text-ink">{row.importance === 'must' ? 'Job asks for:' : 'Job prefers:'}</strong> {row.advert}</p>
          {row.source ? <p className="mt-1 type-helper text-ink-soft"><strong className="text-ink">{row.source.label}:</strong> {row.source.quote}</p> : null}
        </li>)}
      </ul>
    </details>
  )
}
