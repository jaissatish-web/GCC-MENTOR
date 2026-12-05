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
    <label data-workspace-light data-evidence-card={checked ? 'selected' : 'unselected'}
      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-card border p-3 shadow-sm transition-colors focus-within:ring-2 focus-within:ring-teal/60 ${checked ? 'border-teal-600 bg-teal-50' : 'border-line bg-white hover:border-teal-400'}`}>
      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-teal" checked={checked} onChange={event => onChange(event.target.checked)} />
      <span className="min-w-0 flex-1 break-words type-helper text-slate-800">
        <span className="block font-semibold text-slate-900">{kind === 'duty' ? 'I have performed: ' : 'I have this skill: '}{term}</span>
        <span className="mt-1.5 flex flex-wrap gap-1.5">
          <span data-evidence-importance className={`rounded-full px-2 py-0.5 type-caption font-semibold ${importance === 'must' ? 'bg-blue-100 text-blue-900' : 'bg-violet-100 text-violet-900'}`}>{importance === 'must' ? 'Required by this role' : 'Preferred for this role'}</span>
          {checked ? <span data-evidence-selected className="rounded-full bg-teal-700 px-2 py-0.5 type-caption font-semibold text-white">Selected</span>
            : evidence?.question ? <span data-evidence-priority className="rounded-full bg-amber-100 px-2 py-0.5 type-caption font-semibold text-amber-950">Check first</span> : null}
        </span>
        {evidence ? <span data-evidence-advert className="mt-2 block rounded-md border-l-2 border-blue-400 bg-blue-50 px-2.5 py-2 text-blue-950"><strong>From the job advert:</strong> {evidence.advert}</span> : null}
        {kind === 'duty' && sourceQuote ? <span data-evidence-related className="mt-1.5 block rounded-md border-l-2 border-amber-400 bg-amber-50 px-2.5 py-2 text-amber-950"><strong>Related experience:</strong> “{sourceQuote}” <span>(does not confirm this duty)</span></span> : null}
        <span className="mt-2 block text-slate-700">{kind === 'duty' ? <>Add under: {roleLabel || 'Work experience'}</> : 'Add to the skills section of this resume only'}</span>
      </span>
    </label>
  )
}
