import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'
import { sameEvidenceWording } from './evidenceCopy'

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
  const extraAdvert = evidence && !sameEvidenceWording(term, evidence.advert) ? evidence.advert : null
  return (
    <div data-workspace-light data-evidence-card={checked ? 'selected' : 'unselected'}
      className={`min-w-0 rounded-card border shadow-sm transition-colors focus-within:ring-2 focus-within:ring-teal/60 ${checked ? 'border-teal-600 bg-teal-50' : 'border-line bg-white hover:border-teal-400'}`}>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 p-3">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-teal" checked={checked} onChange={event=>onChange(event.target.checked)} />
        <span className="min-w-0 flex-1 break-words text-slate-800 type-helper">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-slate-900">{term}</span>
            <span data-evidence-importance className={`rounded-full px-2 py-0.5 type-caption font-medium ${importance==='must'?'bg-blue-100 text-blue-900':'bg-violet-100 text-violet-900'}`}>{importance==='must'?'Required':'Preferred'}</span>
            {checked ? <span data-evidence-selected className="rounded-full bg-teal-700 px-2 py-0.5 type-caption font-semibold text-white">Selected</span> : null}
          </span>
          {kind==='duty' && sourceQuote ? <span data-evidence-related className="mt-1.5 block rounded-md bg-amber-50 px-2 py-1.5 text-amber-950"><strong>Related:</strong>{roleLabel ? <> <strong>{roleLabel}</strong></> : null} “{sourceQuote.length > 180 ? sourceQuote.slice(0, 177).trimEnd() + '…' : sourceQuote}”</span> : null}
          {kind==='skill' && evidence?.source ? <span data-evidence-related className="mt-1.5 block rounded-md bg-amber-50 px-2 py-1.5 text-amber-950"><strong>Related:</strong> {evidence.source.label} “{evidence.source.quote.length > 180 ? evidence.source.quote.slice(0, 177).trimEnd() + '…' : evidence.source.quote}”</span> : null}
          <span data-evidence-decision className="mt-2 block text-slate-700">{kind==='duty' ? <>I did this at <strong>{roleLabel || 'this role'}</strong>.</> : 'I have this skill.'}</span>
          <span className="mt-1 block type-caption text-slate-700">{checked ? 'Will be considered for this résumé only.' : 'Check to include in this résumé only.'}</span>
        </span>
      </label>
      {extraAdvert ? <details className="mx-3 mb-2 ml-10 text-slate-700 type-helper">
        <summary className="min-h-9 cursor-pointer py-1">View advert wording</summary>
        <p data-evidence-advert className="break-words rounded-md bg-blue-50 px-2 py-1 text-blue-950">{extraAdvert}</p>
      </details> : null}
    </div>
  )
}
