import { Check, ChevronDown, CircleHelp, FileText, UserRound, ScanLine } from 'lucide-react'
import type { ScreeningRequirement } from '@/lib/optimizer/types'
import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'
import { buildJobFitReview, type JobFitGroup } from '@/lib/optimizer/jobFitReview'
import { ProcessingOrbit } from '@/components/ui/Processing'

export function JobFitProcessing({ title, hasAdvert, profileReady }: { title: string; hasAdvert: boolean; profileReady: boolean }) {
  const milestones = [
    { icon: UserRound, title: 'Load your Career Profile', status: profileReady ? 'Completed' : 'In progress' },
    { icon: FileText, title: hasAdvert ? 'Compare with the job description' : 'Check typical role requirements', status: profileReady ? 'In progress' : 'Waiting' },
  ]
  return (
    <section data-job-fit-processing data-workspace-light aria-labelledby="job-fit-processing-heading"
      className="isolate overflow-hidden rounded-card border border-[#27566e] bg-[#071a2d] bg-[radial-gradient(ellipse_at_25%_35%,#10384c,#071a2d_65%)] px-4 py-5 text-white sm:px-8">
      <div className="mx-auto grid max-w-3xl items-center gap-3 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-7">
        <ProcessingOrbit tone="dark" variant="optimizer" glyph="AI" size={160} className="mx-auto" />
        <div className="min-w-0">
          <p className="type-caption font-medium text-[#8ef5df]">Resume Optimizer</p>
          <h2 id="job-fit-processing-heading" className="mt-1 break-words text-[24px] font-semibold leading-tight text-white">Analyzing your job fit</h2>
          <p className="mt-1 break-words type-helper text-[#c2dcec]">{title}</p>
          <div role="status" className="mt-4 flex justify-between type-helper text-[#c2dcec]"><span>Analysis progress</span><span>{profileReady ? 1 : 0} of 2 steps complete</span></div>
          <div role="progressbar" aria-label="Completed analysis steps" aria-valuemin={0} aria-valuemax={2} aria-valuenow={profileReady ? 1 : 0}
            className="mt-2 grid h-2 grid-cols-2 gap-1.5">
            {milestones.map(step => <span key={step.title} className={'rounded-full ' + (step.status === 'Completed' ? 'bg-[#83f0cf]' : step.status === 'In progress' ? 'bg-[#459baf] motion-safe:animate-pulse' : 'bg-[#385468]')} />)}
          </div>
          <ol className="mt-3 grid gap-1">
            {milestones.map(({icon: Icon, title, status}) => <li key={title} className="flex min-h-9 flex-wrap items-center gap-x-2 py-1 type-helper text-[#e1f2fc]">
              {status === 'Completed' ? <Check aria-hidden="true" className="size-4 text-[#83f0cf]" /> : <Icon aria-hidden="true" className="size-4 text-[#96c7df]" />}
              <span>{title}</span><span className={'ml-auto rounded-md px-2 py-0.5 text-xs ' + (status === 'Completed' ? 'bg-[#1d4b45] text-[#b5ffe6]' : status === 'In progress' ? 'bg-[#21415c] text-[#c0ecff]' : 'bg-[#294155] text-[#d6e4ef]')}>{status}</span>
            </li>)}
          </ol>
        </div>
      </div>
    </section>
  )
}

export function JobFitComplete() {
  return <div role="status" data-job-fit-complete data-workspace-light className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 type-helper text-green-950">
    <Check className="size-4 shrink-0 text-green-800" aria-hidden="true" /><span className="font-semibold">Analysis complete</span><span className="ml-auto text-xs">2 of 2 steps complete</span>
  </div>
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
      {total ? <div data-job-evidence-counts className="grid gap-3 rounded-xl border border-[#badad2] bg-[#edf8f4] p-4 sm:p-5 text-slate-900">
        <h2 className="flex items-center gap-2 type-label font-semibold text-[#12473e]"><ScanLine className="size-4 shrink-0" aria-hidden="true" />{typical ? 'Typical role fit' : 'What your profile already shows'}</h2>
        <p className="type-label text-[#17463f]"><strong className="text-[30px] font-semibold leading-none tabular-nums">{counts.supported} of {total}</strong> supported</p>
        <div aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-full bg-[#e1e8ec]">
          {([['bg-[#13836e]', counts.supported], ['bg-[#d49b31]', counts.review], ['bg-[#8296ab]', counts.gap]] as const).map(([color, count]) =>
            <span key={color} className={color} style={{width: `${100 * count / total}%`}} />)}
        </div>
        <div className="flex flex-wrap gap-x-2 gap-y-1.5 type-helper">
          <span className="rounded-md bg-green-100 px-2 py-1 text-green-950">{counts.supported} Supported</span>
          <span className="rounded-md bg-amber-100 px-2 py-1 text-amber-950">{counts.review} Needs review</span>
          <span className="rounded-md bg-slate-200 px-2 py-1 text-slate-900">{counts.gap} Not shown</span>
        </div>
        <p className="type-helper text-slate-700">{typical ? 'Typical requirements only, not an employer’s criteria.' : 'Based on the job advert and what your profile shows. Not a hiring prediction.'}</p>
      </div> : null}

      {strengths.length ? <div className="grid gap-2">
        <h3 className="flex items-center gap-2 type-label font-semibold text-slate-900"><Check aria-hidden="true" className="size-4 text-green-700" />Experience worth highlighting</h3>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {strengths.map((item, i) => <article key={i} data-profile-strength className="min-w-0 rounded-xl border border-[#c7e7dd] border-l-4 border-l-[#409480] bg-[#f1faf7] p-3">
            <p className="break-words type-helper font-semibold text-green-950">{item.term}</p>
            {item.advert && item.advert.toLowerCase() !== item.term.toLowerCase() ? <p className="mt-1 break-words type-helper text-green-950"><span className="font-semibold">Job asks:</span> {item.advert}</p> : null}
            <p className="mt-2 break-words rounded-md bg-white p-2 type-helper text-green-950"><span className="block font-semibold">{item.source?.label}</span>{item.source?.quote}</p>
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
