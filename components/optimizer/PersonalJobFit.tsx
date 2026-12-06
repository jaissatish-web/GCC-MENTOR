import { Check, ChevronDown, CircleHelp, Focus, FileText, UserRound } from 'lucide-react'
import type { ScreeningRequirement } from '@/lib/optimizer/types'
import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'
import { buildJobFitReview, type JobFitGroup } from '@/lib/optimizer/jobFitReview'
import { ProcessingOrbit } from '@/components/ui/Processing'

export function JobFitProcessing({ title, hasAdvert }: { title: string; hasAdvert: boolean }) {
  return (
    <section data-job-fit-processing data-workspace-light aria-busy="true" aria-labelledby="job-fit-processing-heading"
      className="isolate overflow-hidden rounded-card border border-[#27566e] bg-[#071a2d] bg-[radial-gradient(ellipse_at_25%_35%,#10384c,#071a2d_65%)] px-4 py-6 text-white sm:px-8">
      <div className="mx-auto grid max-w-3xl items-center gap-4 sm:grid-cols-[204px_minmax(0,1fr)] sm:gap-7">
        <ProcessingOrbit tone="dark" variant="optimizer" glyph="AI" size={192} className="mx-auto" />
        <div className="min-w-0">
          <p className="type-caption font-semibold uppercase tracking-widest text-[#8ef5df]">Resume Optimizer</p>
          <h2 id="job-fit-processing-heading" className="mt-1 break-words text-[22px] font-semibold leading-tight text-white">Analyzing your job fit</h2>
          <p className="mt-2 break-words type-helper text-[#c2dcec]">{title}</p>
          <p role="status" className="mt-2 type-helper text-[#c2dcec]">
            {hasAdvert ? 'Comparing this advert with your Career Profile.' : 'Checking your Career Profile for experience relevant to this title.'}
          </p>
          <ul aria-label="What this check looks at" className="mt-4 grid gap-2">
            {([[FileText, hasAdvert ? 'Read the job requirements' : 'Identify typical role requirements'], [UserRound, 'Find relevant experience'], [Focus, 'Prepare suggested changes']] as const).map(([Icon, label]) =>
              <li key={label} className="flex min-h-9 items-center gap-2 rounded-lg border border-[#275269] bg-[#0d2638] px-2.5 py-1.5 type-helper text-[#e1f2fc]"><Icon aria-hidden="true" className="size-4 shrink-0 text-[#8ef5df]" />{label}</li>
            )}
          </ul>
        </div>
      </div>
    </section>
  )
}

const statusLabel = { supported: 'Supported', review: 'Needs a check', gap: 'Not shown in profile' }
const statusClass = { supported: 'bg-green-100 text-green-900', review: 'bg-amber-100 text-amber-950', gap: 'bg-slate-100 text-slate-800' }

function GroupContent({ group }: { group: JobFitGroup }) {
  return <div className="grid min-w-0 gap-2">
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800">{group.importance === 'must' ? 'Required' : 'Preferred'}</span>
      <span className={'rounded-full px-2 py-1 text-xs font-medium ' + statusClass[group.status]}>{statusLabel[group.status]}</span>
    </div>
    <div className="rounded-lg bg-slate-100 p-2.5 text-slate-900">
      <p className="text-xs font-semibold">What the job asks for</p>
      <p className="mt-1 break-words type-helper">{group.advert ?? group.label}</p>
    </div>
    {group.needsFullScopeReview ? <p className="type-helper text-slate-700">One matching detail does not establish the whole requirement.</p> : null}
    <div className="grid gap-2">
      {group.details.map((d, i) =>
        <div key={i} className="rounded-lg border border-slate-200 bg-white p-2.5">
          <p className="break-words type-helper font-medium text-slate-900">{d.term} <span className={'ml-1 inline-block rounded-full px-2 py-1 text-xs ' + statusClass[d.status]}>{statusLabel[d.status]}</span></p>
          {d.source ? <p className="mt-1 break-words type-helper text-slate-800"><span className="font-semibold">{d.status === 'supported' ? 'From your profile' : 'Profile context'} · {d.source.label}:</span> {d.source.quote}</p>
            : <p className="mt-1 type-helper text-slate-700">{d.status === 'supported' ? 'Supported by the details saved in your profile.' : 'No direct evidence is shown for this part.'}</p>}
          {d.note ? <p className="mt-1 type-helper text-slate-700">{d.note}</p> : null}
        </div>)}
    </div>
  </div>
}

export function PersonalJobFit({ screening = [], evidence = [], typical = false }: { screening?: ScreeningRequirement[]; evidence?: JobEvidenceRow[]; typical?: boolean }) {
  const { groups, workChecks, counts, strengths, priority } = buildJobFitReview(evidence, screening)
  const total = groups.length
  if (!total && !workChecks.length) return null
  return (
    <div data-personal-job-fit data-workspace-light className="grid min-w-0 gap-3 text-slate-900">
      {total ? <div data-job-evidence-counts className="grid gap-2.5 rounded-xl border border-[#264a61] bg-[#102b40] p-4 text-white">
        <h2 className="type-label font-semibold text-[#dbedf5]">{typical ? 'Typical role fit' : 'Job requirement evidence'}</h2>
        <p className="type-label text-white"><strong className="text-xl font-semibold tabular-nums">{counts.supported} of {total}</strong> supported</p>
        <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-[#355065]">
          {([['bg-[#55e7ba]', counts.supported], ['bg-[#f5c772]', counts.review], ['bg-[#8199ac]', counts.gap]] as const).map(([color, count]) =>
            <span key={color} className={color} style={{width: `${100 * count / total}%`}} />)}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 type-helper text-[#e0edf4]"><span>{counts.supported} Supported</span><span>{counts.review} Needs review</span><span>{counts.gap} Not shown</span></div>
        <p className="type-helper text-[#c1d6e4]">{typical ? 'Typical requirements only, not an employer’s criteria.' : 'Based on the job advert and what your profile shows. Not a hiring prediction.'}</p>
      </div> : null}

      {strengths.length ? <div className="grid gap-2">
        <h3 className="flex items-center gap-2 type-label font-semibold text-slate-900"><Check aria-hidden="true" className="size-4 text-green-700" />What you can highlight</h3>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {strengths.map((item, i) => <article key={i} data-profile-strength className="min-w-0 rounded-xl border border-green-200 bg-green-50 p-3">
            <p className="break-words type-helper font-semibold text-green-950">{item.term}</p>
            {item.advert && item.advert.toLowerCase() !== item.term.toLowerCase() ? <p className="mt-1 break-words type-helper text-green-950"><span className="font-semibold">Job asks:</span> {item.advert}</p> : null}
            <p className="mt-1 break-words type-helper text-green-950"><span className="font-semibold">{item.source?.label}:</span> {item.source?.quote}</p>
          </article>)}
        </div>
      </div> : null}

      {priority ? <details data-priority-requirement className="rounded-xl border border-amber-200 bg-amber-50 px-3">
        <summary className="min-h-11 cursor-pointer break-words py-2.5 type-helper font-semibold text-amber-950"><CircleHelp aria-hidden="true" className="mr-1 inline size-4" />Check before applying: {priority.label}</summary>
        <div className="pb-3"><GroupContent group={priority} /></div>
      </details> : null}

      {groups.length || workChecks.length ? <details className="rounded-xl border border-slate-200 bg-white" data-fit-requirements>
        <summary className="min-h-11 cursor-pointer px-3 py-2.5 type-helper font-semibold text-slate-900">See all requirements</summary>
        <div className="grid gap-2 px-3 pb-3">
          {[...groups, ...workChecks].map(g => <details key={g.id} className="group min-w-0 rounded-lg border border-slate-200 px-2.5">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 type-helper font-medium text-slate-900">
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" /><span className="min-w-0 break-words">{g.label}</span>
            </summary>
            <div className="pb-2.5"><GroupContent group={g} /></div>
          </details>)}
        </div>
      </details> : null}
    </div>
  )
}
