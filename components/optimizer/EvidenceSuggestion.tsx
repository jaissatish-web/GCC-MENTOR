import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'

interface EvidenceSuggestionProps {
  term: string
  importance: 'must' | 'nice'
  kind: 'skill' | 'duty'
  evidence?: JobEvidenceRow
  sourceQuote?: string | null
  roleLabel?: string
  checked: boolean
  onChange: (checked: boolean) => void
}

export function EvidenceSuggestion({ term, importance, kind, evidence, sourceQuote, roleLabel, checked, onChange }: EvidenceSuggestionProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-line bg-white p-3">
      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-teal" checked={checked} onChange={event => onChange(event.target.checked)} />
      <span className="min-w-0 break-words type-helper text-ink">
        <span className="block font-semibold">{kind === 'duty' ? 'I have performed: ' : 'I have this skill: '}{term}</span>
        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-1">
          <span className="font-semibold text-teal">{importance === 'must' ? 'Required by this role' : 'Preferred for this role'}</span>
          {evidence?.question ? <span className="rounded-full bg-gold-bg px-2 type-caption text-gold-text">Check first</span> : null}
        </span>
        {evidence ? <span className="mt-1 block text-ink-soft"><strong className="text-ink">From the job advert:</strong> {evidence.advert}</span> : null}
        {kind === 'duty' && sourceQuote ? <span className="mt-1 block text-ink-soft"><strong className="text-ink">Related experience:</strong> “{sourceQuote}” <span className="text-ink-muted">(does not confirm this duty)</span></span> : null}
        <span className="mt-1 block text-ink-muted">{kind === 'duty' ? <>Add under: {roleLabel || 'Work experience'}</> : 'Add to the skills section of this resume only'}</span>
      </span>
    </label>
  )
}
