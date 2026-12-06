import { cn } from '@/lib/utils'
import type { TailoringSuggestion } from '@/lib/optimizer/tailoringReview'

export interface ReviewState {
  checked?: boolean
  editedText?: string
}

const GROUPS = [
  { id: 'polish', title: 'Polish recorded wording' },
  { id: 'prioritize', title: 'Bring relevant evidence forward' },
  { id: 'trim', title: 'Trim from this résumé' },
  { id: 'add', title: 'Add only if it’s true for you' },
] as const
const groupFor = (item: TailoringSuggestion) => item.action === 'remove' ? 'trim' : item.action === 'prioritize' ? 'prioritize' : item.action === 'add' && item.requiresConfirmation ? 'add' : 'polish'
const groupTone = {
  polish: 'border-l-[#4a8baf] bg-[#f0f7fb]',
  prioritize: 'border-l-[#3e907e] bg-[#edf8f4]',
  trim: 'border-l-[#8272ac] bg-[#f7f4fb]',
  add: 'border-l-[#b68434] bg-[#fff8e9]',
}
const bulkLabel = { polish: 'polishes', prioritize: 'moves', trim: 'trims', add: 'additions' } as const

export function TailoringReview({ rows, choices, setChoices }: {
  rows: TailoringSuggestion[]
  choices: Record<string, ReviewState>
  setChoices: (change: (previous: Record<string, ReviewState>) => Record<string, ReviewState>) => void
}) {
  const change = (id: string, next: ReviewState) =>
    setChoices(prev => ({ ...prev, [id]: { ...prev[id], ...next } }))
  return (
    <section aria-labelledby="tailoring-actions" className="grid gap-3 rounded-card border border-line bg-white p-4 sm:p-5" data-workspace-light>
      <div>
        <h2 id="tailoring-actions" className="type-section font-semibold text-slate-900">Review suggested changes</h2>
        <p className="mt-1 type-helper text-slate-600">Select what to change in this résumé. Unchecked lines stay as they are.</p>
      </div>
      {rows.length ? GROUPS.map(group => {
        const items = rows.filter(row => groupFor(row) === group.id)
        if (!items.length) return null
        const bulk = items.filter(row => !row.requiresConfirmation && (choices[row.id]?.editedText === undefined || Boolean(choices[row.id].editedText?.trim())))
        const complete = bulk.length > 0 && bulk.every(row => choices[row.id]?.checked)
        return (
          <div key={group.id} className="grid gap-2" data-tailoring-group={group.id}>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <h3 className="type-label font-semibold text-slate-800">{group.title}</h3>
              {bulk.length ? <button type="button" onClick={() => setChoices(prev => {
                const next = { ...prev }
                for (const row of bulk) next[row.id] = { ...next[row.id], checked: !complete }
                return next
              })} className="min-h-11 rounded-md px-2 text-sm font-semibold text-green-800 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-green-800">
                {complete ? 'Clear all' : 'Select all'} {bulkLabel[group.id]}
              </button> : null}
            </div>
            {group.id === 'add' ? <p className="type-helper text-slate-600">Confirm each new fact separately, for the role or section shown.</p> : null}
            {items.map(row => {
              const choice = choices[row.id]
              const disabled = row.action !== 'remove' && choice?.editedText !== undefined && !choice.editedText.trim()
              const editable = row.action !== 'remove' && !(row.action === 'prioritize' && row.section === 'skills')
              return (
                <article key={row.id} data-tailoring-suggestion={row.id} className={cn('grid gap-2 rounded-xl border border-slate-200 border-l-4 p-3', groupTone[group.id], choice?.checked && 'ring-1 ring-green-700')}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 type-helper">
                    <span className="rounded-md bg-green-100 px-2 py-0.5 font-semibold text-green-900">{row.destination}</span>
                    {row.requirement ? <span className="break-words text-slate-600">Job asks for: {row.requirement}</span> : row.action === 'remove' ? <span className="text-slate-600">Suggested for a shorter résumé</span> : null}
                  </div>
                  <div className="min-w-0 rounded-lg bg-white px-2.5 py-2 text-slate-900">
                    <p className="text-xs font-semibold text-slate-600">{row.action === 'remove' ? 'Line to remove' : row.action === 'prioritize' ? 'Move this higher' : 'Suggested résumé line'}</p>
                    <p className="mt-0.5 break-words text-sm font-medium leading-relaxed">{choice?.editedText ?? row.text}</p>
                  </div>
                  <p className="break-words type-helper text-slate-600">{row.source && row.source.trim() !== row.text.trim() ? <>{row.requiresConfirmation ? 'Related profile context: ' : 'Profile source: '}<q>{row.source}</q></> : row.requiresConfirmation ? 'Not in your saved profile.' : row.source ? 'From your saved profile.' : 'No profile excerpt available.'}</p>
                  {editable ? <details className="type-helper text-slate-700">
                    <summary className="flex min-h-10 cursor-pointer items-center font-semibold text-green-800">Edit suggested line</summary>
                    <label className="grid gap-1">
                      <span>Edit wording, not the underlying fact.</span>
                      <textarea className="min-h-20 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-green-800" rows={2} maxLength={500} value={choice?.editedText ?? row.text} onChange={event => {
                        const value = event.target.value
                        change(row.id, { editedText: value === row.text ? undefined : value, ...((!value.trim() || row.requiresConfirmation) && { checked: false }) })
                      }} />
                    </label>
                    <button type="button" onClick={() => change(row.id, { editedText: undefined, ...(row.requiresConfirmation && { checked: false }) })} className="min-h-10 font-semibold text-green-800 underline-offset-2 hover:underline">Reset wording</button>
                  </details> : null}
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900">
                    <input type="checkbox" checked={!!choice?.checked} disabled={disabled} onChange={event => change(row.id, { checked: event.target.checked })} className="size-4 shrink-0 accent-green-700" />
                    <span>{row.requiresConfirmation ? `I confirm this is true for ${row.destination}` : row.action === 'remove' ? 'Remove this line from this résumé' : row.action === 'prioritize' ? 'Move this to the top of this section' : 'Use this line in my résumé'}</span>
                  </label>
                </article>
              )
            })}
          </div>
        )
      }) : <p className="type-helper text-slate-600">No suggestions are ready for the selected approach and sections. Choose another approach or add an instruction below.</p>}
    </section>
  )
}
