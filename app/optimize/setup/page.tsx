'use client'
import { PageSkeleton } from '@/components/ui/Skeleton'

import { useRouter } from 'next/navigation'
import { Check, Layers3, Pencil, Target } from 'lucide-react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/Button'
import { ProcessingOrbit, ProcessingSteps } from '@/components/ui/Processing'
import { setupNotes } from '@/lib/processingNotes'
import { Card } from '@/components/ui/Card'
import { FlowHeader } from '@/components/optimizer/FlowHeader'
import { cn } from '@/lib/utils'
import {
  OPTIMIZATION_BUILD_STEPS_KEY,
  OPTIMIZATION_REPLACE_PACKAGE_KEY,
  OPTIMIZATION_TARGET_DRAFT_KEY,
} from '@/lib/onboardingDraft'
import type { MatchScore } from '@/lib/optimizer/types'
import { JobScoreDetails } from '@/components/optimizer/JobScoreDetails'
import { EvidenceSuggestion } from '@/components/optimizer/EvidenceSuggestion'
import { JobEvidenceMap } from '@/components/optimizer/JobEvidenceMap'
import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'
import { PartBars } from '@/components/optimizer/MatchScore'
import type { OptimizationLevel } from '@/types/package'
import { Alert } from '@/components/ui/Alert'
import { CTA, NAMES } from '@/lib/serviceLabels'
import { APPLICATION_NOTES_EXAMPLES, APPLICATION_NOTES_MAX } from '@/lib/optimizer/applicationNotes'

/** Step 2: job check, recommended level and explicit choices before building.
 * Score goals are evidence-limited; final measured scores and editable review
 * continue to use the existing package/preview workflow.
 */

interface TargetDraft {
  target_job_title: string
  target_industry: string
  job_description: string
}

interface ExperienceRow {
  id: string
  company: string
  label: string
  /** False for a job listed with no duties (nothing to reword). */
  hasDuties: boolean
}

// Presentation only. Keep the API's `high` value for the Hard option.
const LEVELS = [
  {
    value: 'easy',
    label: 'Easy',
    fit: 'Your resume already fits the job.',
    changes: ['Polish your summary and work bullets.', 'Use only facts saved in your profile.'],
    icon: Pencil,
    surface: 'border-teal-200 hover:border-teal-600 peer-checked:border-teal-700 peer-checked:ring-teal-700',
    header: 'bg-teal-50',
    accent: 'bg-teal-100 text-teal-900',
    ink: 'text-teal-800',
  },
  {
    value: 'moderate',
    label: 'Moderate',
    fit: 'Your relevant experience needs more emphasis.',
    changes: ['Bring the most relevant work to the front.', 'Review suggested duties and skills before adding them.'],
    icon: Target,
    surface: 'border-blue-200 hover:border-blue-600 peer-checked:border-blue-700 peer-checked:ring-blue-700',
    header: 'bg-blue-50',
    accent: 'bg-blue-100 text-blue-900',
    ink: 'text-blue-800',
  },
  {
    value: 'high',
    label: 'Hard',
    fit: 'Your resume needs a more thorough rewrite.',
    changes: ['Tailor selected sections more closely to the job.', 'Review more suggested duties, when available.'],
    icon: Layers3,
    surface: 'border-violet-200 hover:border-violet-600 peer-checked:border-violet-700 peer-checked:ring-violet-700',
    header: 'bg-violet-50',
    accent: 'bg-violet-100 text-violet-900',
    ink: 'text-violet-800',
  },
] as const

interface JobCheck {
  jobEvidence?: JobEvidenceRow[]
  beforeScore?: MatchScore
  resumeSkills?: Array<{ id: string; term: string; importance: 'must' | 'nice'; kind: string }>
  recommendedLevel?: OptimizationLevel | null
  dutySuggestions?: Array<{ id: string; term: string; block: string; quote: string | null; importance: 'must' | 'nice'; levels: OptimizationLevel[] }>
  mode: 'job_description' | 'target_title_only'
  fieldMatch: 'same' | 'related' | 'different'
  jobField: string
  candidateField: string
  before: number | null
  expected: Record<OptimizationLevel, number | null>
  askCertifications: Array<{ term: string; importance: 'must' | 'nice'; gain: number | null }>
  /** Tools, standards and skills to review in the single Career Profile editor. */
  askSkills?: Array<{ term: string; importance: 'must' | 'nice'; gain: number | null }>
  /** High's best score if the user has every skill and certificate the job asks for. */
  highIfConfirmed?: number | null
  /** No advert pasted: matched against the typical Gulf advert for the title. */
  typical?: boolean
  typicalAdvert?: string
}

function SetupScreen() {
  const router = useRouter()
  const [draft, setDraft] = useState<TargetDraft | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const [experiences, setExperiences] = useState<ExperienceRow[]>([])
  const [summaryOn, setSummaryOn] = useState(true)
  const [skillsOn, setSkillsOn] = useState(true)
  const [confirmedSkills, setConfirmedSkills] = useState<string[]>([])
  const [confirmedRequirements, setConfirmedRequirements] = useState<string[]>([])
  const [expOn, setExpOn] = useState<Record<string, boolean>>({})
  const [level, setLevel] = useState<OptimizationLevel>('moderate')
  const [levelSelected, setLevelSelected] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showDescription, setShowDescription] = useState(false)
  // Optimizer v3: the job check, and the first-time agreement.
  const [check, setCheck] = useState<JobCheck | null>(null)
  const [checkState, setCheckState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [firstTime, setFirstTime] = useState(false)
  const [consented, setConsented] = useState(true)
  const [agreed, setAgreed] = useState(false)
  const [applicationNotes, setApplicationNotes] = useState('')
  const [notesConfirmed, setNotesConfirmed] = useState(false)
  const [notesError, setNotesError] = useState<string | null>(null)
  const notesRef = useRef<HTMLTextAreaElement>(null)
  const needsNotesConfirmation = Boolean(applicationNotes.trim()) && !notesConfirmed
  const didInit = useRef(false)
  const lastCheck = useRef(-1)
  const [checkRun, setCheckRun] = useState(0)
  useEffect(() => { if (notesError && !submitting) notesRef.current?.focus() }, [notesError, submitting])

  useEffect(() => {
    if (didInit.current) return
    didInit.current = true

    const raw = window.sessionStorage.getItem(OPTIMIZATION_TARGET_DRAFT_KEY)
    if (!raw) {
      router.replace('/optimize/target')
      return
    }
    let parsed: TargetDraft
    try {
      parsed = JSON.parse(raw) as TargetDraft
    } catch {
      router.replace('/optimize/target')
      return
    }
    if (typeof parsed?.target_job_title !== 'string' || parsed.target_job_title.trim() === '') {
      router.replace('/optimize/target')
      return
    }
    setDraft({
      target_job_title: parsed.target_job_title,
      target_industry: typeof parsed.target_industry === 'string' ? parsed.target_industry : '',
      job_description: typeof parsed.job_description === 'string' ? parsed.job_description : '',
    })

    fetch('/api/profile', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        const list: Array<{ id?: string; company?: string; role?: string; highlights?: string[] | null; description?: string | null }> = Array.isArray(data?.work_experience)
          ? data.work_experience
          : []
        const rows: ExperienceRow[] = list
          .filter((e) => typeof e.id === 'string' && e.id !== '')
          .map((e) => ({
            id: e.id as string,
            company: e.company ?? '',
            label: [e.role, e.company].filter(Boolean).join(' · '),
            hasDuties: (e.highlights ?? []).some((h) => h.trim() !== '') || !!e.description?.trim(),
          }))
        setProfileId(typeof data?.id === 'string' ? (data.id as string) : null)
        setExperiences(rows)
        const allOn: Record<string, boolean> = {}
        for (const r of rows) allOn[r.id] = true
        setExpOn(allOn)
      })
      .catch(() => {
        setProfileId(null)
        setLoadError('Could not load your Career Profile. Please go back and try again.')
      })
  }, [router])

  // CHECK THIS JOB (optimizer v3, 2026-10-02). One analysis, cached and reused
  // by the build — so it runs while the user reads the levels and the build
  // then only writes. Optimization waits for a successful check and a level choice.
  // Retry reruns the check. Returning after editing Career Profile reloads it
  // and checks the saved facts using the same cached-analysis service.
  useEffect(() => {
    if (!draft || !profileId || lastCheck.current === checkRun) return
    lastCheck.current = checkRun
    setCheckState('loading')
    fetch('/api/optimize/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId,
        targetFields: { target_job_title: draft.target_job_title, target_industry: draft.target_industry.trim() || null },
        jobDescription: draft.job_description.trim() || null,
      }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (!data.check?.expected) throw new Error('Missing job check')
        setCheck(data.check as JobCheck)
        setFirstTime(!!data.firstTime)
        setConsented(!!data.consented)
        setCheckState('done')
      })
      .catch(() => {
        setCheckState('error')
      })
  }, [draft, profileId, checkRun])

  const selectedIds = useMemo(() => experiences.filter((e) => expOn[e.id]).map((e) => e.id), [experiences, expOn])
  const nothingSelected = !summaryOn && !skillsOn && selectedIds.length === 0 && (level === 'easy' || !(check?.resumeSkills ?? []).some(item => confirmedSkills.includes(item.id)))
  const allSelected = summaryOn && skillsOn && selectedIds.length === experiences.length
  const availableSuggestions = (check?.dutySuggestions ?? []).filter((item) => item.levels.includes(level) && (item.block === 'summary' ? summaryOn : selectedIds.includes(item.block)))
  const resumeSkills = check?.resumeSkills
  const evidenceFor = (term: string) => check?.typical ? undefined : check?.jobEvidence?.find(row => row.term === term && row.status === 'ask')
  const prioritize = <T extends {term: string},>(items: T[]) => [...items].sort((a, b) => Number(!!evidenceFor(b.term)?.question) - Number(!!evidenceFor(a.term)?.question))
  const visibleSuggestions = levelSelected && level !== 'easy' ? new Set([...availableSuggestions, ...(resumeSkills ?? [])].map(item => item.term)) : new Set<string>()
  const selectedSkills = useMemo(() => level === 'easy' ? [] : (resumeSkills ?? []).filter((item) => confirmedSkills.includes(item.id)).map((item) => item.id), [level, resumeSkills, confirmedSkills])
  const selectedRequirements = availableSuggestions.filter((item) => confirmedRequirements.includes(item.id)).map((item) => item.id)
  const hasJobDescription = !!draft && draft.job_description.trim() !== ''

  // Named steps for the build screen, from what is selected.
  const buildSteps = useMemo(() => {
    if (!draft) return []
    const list: string[] = [
      hasJobDescription ? 'Reading the job description' : `Working out what ${draft.target_job_title} roles ask for`,
      'Scoring your current resume (before)',
    ]
    if (summaryOn) list.push('Rewriting your summary')
    for (const e of experiences) if (expOn[e.id]) list.push(e.hasDuties ? `Rewriting your activities at ${e.company || 'this role'}` : `Checking what fits this job at ${e.company || 'this role'}`)
    if (skillsOn) list.push('Ordering skills by relevance')
    list.push('Checking recorded facts and your confirmations for this resume')
    list.push('Scoring your optimized resume (after)')
    return Array.from(new Set(list))
  }, [draft, hasJobDescription, summaryOn, skillsOn, experiences, expOn])

  // Moderate and High add points: the first time, the user agrees once.
  const checkReady = checkState === 'done' && check !== null
  const needsAgreement = levelSelected && level !== 'easy' && !consented
  const onSubmit = useCallback(async () => {
    if (!draft || !profileId || !checkReady || !levelSelected || submitting || nothingSelected || needsNotesConfirmation || (needsAgreement && !agreed)) return
    setError(null)
    setNotesError(null)
    setSubmitting(true)
    try {
      const res = await fetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId,
          targetFields: {
            target_job_title: draft.target_job_title,
            target_industry: draft.target_industry.trim() !== '' ? draft.target_industry : null,
          },
          jobDescription: hasJobDescription ? draft.job_description : null,
          selectedBlocks: { summary: summaryOn, experienceIds: selectedIds, skills: skillsOn, confirmedRequirements: selectedRequirements, confirmedSkills: selectedSkills, ...(applicationNotes.trim() ? { applicationNotes: applicationNotes.trim() } : {}) },
          ...(applicationNotes.trim() && notesConfirmed ? { confirmApplicationNotes: true } : {}),
          level,
          analysisId: null,
          ...(needsAgreement && agreed ? { acceptTerms: true } : {}),
        }),
      })
      const responseBody = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (responseBody?.code === 'APPLICATION_NOTES') {
          setNotesError((responseBody?.error as string) ?? 'Please check your résumé instructions.')
        } else {
          setError((responseBody?.error as string) ?? 'Could not start the optimization. Please try again.')
        }
        setSubmitting(false)
        return
      }
      if (responseBody?.success && responseBody?.packageId) {
        const newPackageId = (responseBody.packageId as string).replace(/[^a-zA-Z0-9-]/g, '')
        window.sessionStorage.removeItem(OPTIMIZATION_TARGET_DRAFT_KEY)
        try {
          window.sessionStorage.setItem(
            OPTIMIZATION_BUILD_STEPS_KEY,
            JSON.stringify({ packageId: newPackageId, steps: buildSteps }),
          )
        } catch {
          /* generate falls back to its generic steps */
        }
        // Replace an older CV for the same job only now that the new one exists.
        const replaceId = window.sessionStorage.getItem(OPTIMIZATION_REPLACE_PACKAGE_KEY)
        window.sessionStorage.removeItem(OPTIMIZATION_REPLACE_PACKAGE_KEY)
        if (replaceId) {
          await fetch(`/api/packages/${encodeURIComponent(replaceId)}`, { method: 'DELETE' }).catch(() => {
            /* best-effort: the new CV exists */
          })
        }
        router.push(
          responseBody?.requiresPayment ? `/optimize/pay/${newPackageId}` : `/optimize/generate/${newPackageId}`,
        )
        return
      }
      setError('Unexpected response from the server.')
      setSubmitting(false)
    } catch {
      setError('Network error. Please check your connection and try again.')
      setSubmitting(false)
    }
  }, [draft, profileId, checkReady, levelSelected, submitting, nothingSelected, hasJobDescription, summaryOn, skillsOn, selectedIds, selectedRequirements, selectedSkills, level, router, buildSteps, needsAgreement, agreed, applicationNotes, notesConfirmed, needsNotesConfirmation])

  if (!draft) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <PageSkeleton label="Loading your profile" />
      </main>
    )
  }

  // Phase A is a row insert — a short wait.
  if (submitting) {
    return (
      <main className="relative flex min-h-dvh flex-col overflow-hidden bg-canvas font-redesign-sans">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-teal-soft/30"
        />
        <div className="relative mx-auto flex w-full max-w-[460px] flex-1 flex-col items-center justify-center gap-6 px-6 py-12">
          <ProcessingOrbit size={128} />
          <h1 className="text-center font-display type-title leading-tight text-ink">
            Saving your job details
            <span className="block text-gold">{draft.target_job_title}</span>
          </h1>
          <ProcessingSteps
            steps={['Saving your job details', 'Starting the optimization']}
            activeIndex={0}
            notes={setupNotes(hasJobDescription)}
          />
        </div>
      </main>
    )
  }

  return (
    <main className="flex min-h-dvh flex-col font-redesign-sans">
      <div className="ui-page ui-page-form page-gutter mx-auto flex w-full flex-1 flex-col pb-10">
        <FlowHeader
          step={2}
          onBack={() => router.push('/optimize/target')}
          backLabel="Back to Job Details"
          title={`Choose your ${NAMES.level.toLowerCase()}`}
          subtitle="Pick how closely to tailor your resume to this job."
        />

        {loadError ? <Alert variant="danger">{loadError}</Alert> : null}

        {/* 1. What we are optimizing for */}
        <Card tone="light" className="flex flex-col gap-2 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="type-helper font-semibold uppercase tracking-[0.12em] text-ink-muted">{NAMES.targetJob}</p>
              <p className="mt-0.5 break-words font-display type-section leading-tight text-ink">{draft.target_job_title}</p>
              <p className="mt-1 type-helper text-ink-soft">
                {hasJobDescription
                  ? `${NAMES.jobDescription} added`
                  : `No ${NAMES.jobDescription.toLowerCase()} — the ATS score will be an estimate`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push('/optimize/target')}
              className="min-h-11 shrink-0 px-2 type-helper font-semibold text-teal underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              Change
            </button>
          </div>
          {hasJobDescription ? (
            <>
              <button
                type="button"
                aria-expanded={showDescription}
                onClick={() => setShowDescription((v) => !v)}
                className="min-h-11 self-start type-helper font-semibold text-teal underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
              >
                {showDescription ? 'Hide job description' : 'Show job description'}
              </button>
              {showDescription ? (
                <div className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-ctl border border-line bg-canvas p-3 type-helper leading-relaxed text-ink-soft">
                  {draft.job_description}
                </div>
              ) : null}
            </>
          ) : null}
        </Card>

        {/* 1b. Job check — field match, honest scores, certificates to ask about */}
        <JobCheckCard state={checkState} check={check} selectableTerms={visibleSuggestions} title={draft.target_job_title} onPasteAdvert={() => router.push('/optimize/target')} />

        {checkState === 'error' ? (
          <Alert variant="danger">
            <p>ATS compatibility checking could not finish. Retry the check before choosing your optimization level.</p>
            <Button variant="secondary" className="mt-3" onClick={() => { setCheckState('loading'); setCheckRun((n) => n + 1) }}>
              Retry ATS check
            </Button>
          </Alert>
        ) : null}

        {/* 2. The level */}
        <Card tone="light" className="p-5">
          <fieldset disabled={!checkReady || submitting} aria-describedby="optimization-status" className="flex min-w-0 flex-col gap-3">
            <legend className="mb-2 type-label font-semibold text-ink">{NAMES.level}</legend>
            <div role="radiogroup" aria-label={NAMES.level} className="grid gap-3 lg:grid-cols-3">
              {LEVELS.map((option) => {
                const selected = levelSelected && level === option.value
                const recommended = check?.recommendedLevel === option.value
                const estimate = check?.expected[option.value]
                const Icon = option.icon
                const id = `optimization-level-${option.value}`
                return (
                  <div key={option.value} className="relative flex min-w-0">
                    <input
                      id={id}
                      type="radio"
                      name="optimization-level"
                      className="peer sr-only"
                      value={option.value}
                      aria-labelledby={`${id}-title${recommended ? ` ${id}-recommended` : ''}`}
                      aria-describedby={`${id}-description ${id}-estimate`}
                      checked={selected}
                      onChange={() => { setLevel(option.value); setLevelSelected(true) }}
                    />
                    <label
                      htmlFor={id}
                      data-workspace-light
                      className={cn(
                        'flex w-full cursor-pointer flex-col rounded-card border bg-white text-left shadow-sm transition-colors peer-checked:ring-1 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-slate-800 peer-disabled:cursor-not-allowed motion-reduce:transition-none',
                        option.surface,
                      )}
                    >
                      <span className={cn('flex items-center gap-2.5 rounded-t-[inherit] px-3 py-2.5', option.header)}>
                        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', option.accent)}>
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <span id={`${id}-title`} className="text-base font-semibold leading-tight text-ink">{option.label}</span>
                        {recommended ? <span id={`${id}-recommended`} className={cn('rounded px-1.5 py-0.5 text-xs font-semibold leading-tight lg:hidden', option.accent)}>Recommended</span> : null}
                        <span aria-hidden="true" className={cn('ml-auto flex size-4 shrink-0 items-center justify-center rounded-full border', selected ? 'border-slate-800 bg-slate-800' : 'border-slate-500 bg-white')}>
                          {selected ? <span className="size-1.5 rounded-full bg-white" /> : null}
                        </span>
                      </span>
                      <span id={`${id}-description`} className="flex flex-col gap-2.5 px-3 py-3">
                        <span className="hidden min-h-[18px] items-center lg:flex">
                          {recommended ? <span className={cn('rounded px-1.5 py-0.5 text-xs font-semibold leading-tight', option.accent)} aria-hidden="true">Recommended</span> : null}
                        </span>
                        <span className="text-sm leading-snug text-ink"><span className={cn('font-semibold', option.ink)}>Choose if:</span> {option.fit}</span>
                        <span className="flex flex-col gap-1.5 border-t border-slate-100 pt-2 text-sm leading-snug text-slate-700">
                          {option.changes.map((change) => (
                            <span key={change} className="flex items-start gap-1.5">
                              <Check aria-hidden="true" className={cn('mt-0.5 size-3.5 shrink-0', option.ink)} />
                              <span>{change}</span>
                            </span>
                          ))}
                        </span>
                      </span>
                      <span id={`${id}-estimate`} className="mt-auto border-t border-slate-100 px-3 py-2 text-xs font-medium leading-snug text-slate-700">
                        {estimate === null ? 'Estimate pending: confirm dates' : estimate === undefined ? 'Checking job match…' : `Estimated match: ${estimate}%`}
                      </span>
                    </label>
                  </div>
                )
              })}
            </div>
            <p className="type-helper leading-snug text-ink-soft">Estimates use your saved experience, not an employer’s ATS. Confirm only duties or skills you actually have.</p>
            {levelSelected && level === 'high' && typeof check?.highIfConfirmed === 'number' && typeof check.expected.high === 'number' && check.highIfConfirmed > check.expected.high ? (
              <p className="type-helper leading-snug text-ink-soft">Potential match: {check.highIfConfirmed}% if you confirm the listed skills.</p>
            ) : null}

            {/* Explicit skills are added only to this application resume. */}
            {levelSelected && level !== 'easy' && resumeSkills?.length ? (
              <div className="flex flex-col gap-3 rounded-ctl border border-teal/30 bg-canvas p-4">
                <h2 className="type-label font-semibold text-ink">Choose skills for this resume only</h2>
                <p id="resume-skills-guidance" className="type-helper leading-relaxed text-ink-soft">Tick each skill you have. It won’t be linked to an employer or saved to your Career Profile.</p>
                {prioritize(resumeSkills).map(item => <EvidenceSuggestion key={item.id} kind="skill" term={item.term} importance={item.importance}
                  evidence={evidenceFor(item.term)} checked={confirmedSkills.includes(item.id)}
                  onChange={checked => setConfirmedSkills(prev => checked ? [...prev, item.id] : prev.filter(id => id !== item.id))} />)}
                <p role="status" className="type-helper font-semibold text-teal">{selectedSkills.length} resume-only {selectedSkills.length === 1 ? 'skill' : 'skills'} selected</p>
              </div>
            ) : null}

            {/* Parts to rewrite — all by default, adjustable. */}
            <details open className="group rounded-ctl border border-line bg-canvas px-3 py-2">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 type-helper font-semibold text-ink">
                <span>Choose which parts to rewrite</span>
                <span className="type-caption font-normal text-ink-muted">
                  {allSelected ? 'All selected' : nothingSelected ? 'None selected' : 'Some selected'}
                </span>
              </summary>
              <div className="flex flex-col gap-2 pb-2 pt-1">
                <PartToggle label="Professional summary" on={summaryOn} onToggle={() => setSummaryOn((v) => !v)} />
                {experiences.map((e) => (
                  <PartToggle
                    key={e.id}
                    label={e.label || 'Work experience'}
                    on={!!expOn[e.id]}
                    onToggle={() => setExpOn((prev) => ({ ...prev, [e.id]: !prev[e.id] }))}
                  />
                ))}
                <PartToggle label="Skills — order existing skills by relevance" on={skillsOn} onToggle={() => setSkillsOn((v) => !v)} />
                <p className="type-helper text-ink-muted">Deselected parts keep their original content. Existing skills can be reordered; only the extra skills you explicitly select above are added.</p>
              </div>
            </details>
            {levelSelected && level !== 'easy' ? (
              <div className="flex flex-col gap-3 rounded-ctl border border-line bg-canvas p-3">
                <h2 className="type-label font-semibold text-ink">Choose additional duties you have actually performed</h2>
                <p id="resume-duties-guidance" className="type-helper leading-relaxed text-ink-soft">Tick each duty only if you performed it in the role shown. You can edit or undo additions in the final review.</p>
                {availableSuggestions.length ? prioritize(availableSuggestions).map(item => (
                  <EvidenceSuggestion key={item.id} kind="duty" term={item.term} importance={item.importance}
                    evidence={evidenceFor(item.term)} sourceQuote={item.quote}
                    roleLabel={item.block === 'summary' ? 'Professional summary' : experiences.find(entry => entry.id === item.block)?.label}
                    checked={confirmedRequirements.includes(item.id)}
                    onChange={checked => setConfirmedRequirements(prev => checked ? [...prev, item.id] : prev.filter(id => id !== item.id))} />
                )) : <p className="type-helper text-ink-soft">No additional duties available for this level and your selected sections. You can continue by polishing your recorded facts.</p>}
                <p role="status" className="type-helper font-semibold text-teal">{selectedRequirements.length} additional {selectedRequirements.length === 1 ? 'duty' : 'duties'} selected</p>
              </div>
            ) : null}
          </fieldset>
        </Card>

        {levelSelected ? (
          <Card tone="light" className="flex flex-col gap-3 border-teal/25 p-4 sm:p-5">
            <div>
              <label htmlFor="application-notes" className="type-label font-semibold text-ink">Anything else we should follow?</label>
              <span className="ml-2 type-helper text-ink-muted">Optional</span>
              <p id="application-notes-help" className="mt-1 type-helper text-ink-soft">Add, keep or remove a specific responsibility, or correct an employer spelling. Name the role or project, one instruction per line. This résumé only.</p>
            </div>
            <textarea
              ref={notesRef}
              id="application-notes"
              aria-describedby={notesError ? 'application-notes-help application-notes-error' : 'application-notes-help'}
              aria-invalid={Boolean(notesError)}
              value={applicationNotes}
              maxLength={APPLICATION_NOTES_MAX}
              disabled={submitting}
              rows={3}
              placeholder={APPLICATION_NOTES_EXAMPLES[0]}
              onChange={event => { setApplicationNotes(event.target.value); setNotesConfirmed(false); setNotesError(null) }}
              className="min-h-24 w-full resize-y rounded-ctl border border-line bg-white px-3 py-2.5 text-slate-900 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            />
            <details className="type-helper text-ink-soft">
              <summary className="min-h-8 cursor-pointer text-ink">See examples</summary>
              <ul className="list-disc space-y-1 pl-5">{APPLICATION_NOTES_EXAMPLES.map(text => <li key={text}>{text}</li>)}</ul>
              <p className="mt-2">To add new experience, choose Moderate or Hard. Use the exact saved text for a removal.</p>
            </details>
            {notesError ? <p id="application-notes-error" role="alert" className="type-helper font-medium text-red-700">{notesError}</p> : null}
            {applicationNotes.trim() ? (
              <label className="flex cursor-pointer items-start gap-2 type-helper text-ink">
                <input type="checkbox" checked={notesConfirmed} disabled={submitting} onChange={event => setNotesConfirmed(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-teal" />
                <span>I confirm that any added or corrected information is true and for this résumé only.</span>
              </label>
            ) : null}
          </Card>
        ) : null}

        {/* 3. What you get */}
        <div className="rounded-card border border-teal/30 bg-teal-soft/50 px-4 py-3 type-helper leading-relaxed text-ink-soft">
          <strong className="text-ink">You will see:</strong> your {NAMES.atsScore} before and after for this job,
          your full original data and optimised resume, with the existing edit, keep and undo choices before saving or downloading.
        </div>

        {/* First time only: how it works, and the one-time agreement (migration 061). */}
        {needsAgreement ? (
          <Card tone="light" className="flex flex-col gap-3 border-gold/50 p-5">
            <p className="type-label font-semibold text-ink">{firstTime ? 'Your first optimization — how it works' : 'Before you optimize'}</p>
            <ul className="flex flex-col gap-1.5 type-helper leading-snug text-ink-soft">
              <li>• <strong className="text-ink">Easy</strong> rewords only what your profile says.</li>
              <li>• <strong className="text-ink">Moderate</strong> and <strong className="text-ink">Hard</strong> offer separate suggestions for duties you may have performed. Select only what is true.</li>
              <li>• The optimizer does not invent or change qualifications, employers, titles or dates. You can explicitly correct an employer spelling for this résumé.</li>
              <li>• Only duties you confirm for this application are included. Unselected suggestions are not added; review every generated line before using it.</li>
            </ul>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-ctl border border-line bg-canvas p-3 type-helper text-ink">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-teal" />
              <span>I understand, and I will only send resumes that are true about me — I can talk about every line in an interview.</span>
            </label>
          </Card>
        ) : null}

        {error ? <Alert variant="danger">{error}</Alert> : null}
        {nothingSelected ? (
          <p className="text-center type-helper text-ink-muted">Select the summary, skills ordering or at least one role to optimise.</p>
        ) : null}

        <p id="optimization-status" role="status" className="text-center type-helper text-ink-soft">
          {!checkReady
            ? checkState === 'error' ? 'Retry ATS checking to continue.' : 'Checking ATS compatibility — optimization unlocks when your results are ready.'
            : !levelSelected ? 'Review your ATS results, then choose Easy, Moderate or Hard and confirm any relevant suggestions.'
            : 'Review your selected level and suggestions, then optimize your resume when you are ready.'}
        </p>
        <Button
          variant="purchase"
          className="w-full"
          disabled={!checkReady || !levelSelected || submitting || !profileId || nothingSelected || needsNotesConfirmation || (needsAgreement && !agreed)}
          onClick={onSubmit}
        >
          {CTA.optimizeCv}
        </Button>
      </div>
    </main>
  )
}

/**
 * The job check (optimizer v3). Field match first — a different field is said
 * plainly, with the honest low score — then certificates the job asks for that
 * the profile does not show: never added for the user, shown as screening gaps, never fabricated for the user.
 */
function JobCheckCard({ state, check, selectableTerms, title, onPasteAdvert }: { selectableTerms: ReadonlySet<string>; state: 'idle' | 'loading' | 'done' | 'error'; check: JobCheck | null; title: string; onPasteAdvert: () => void }) {
  const [showAdvert, setShowAdvert] = useState(false)
  if (state === 'idle' || state === 'error') return null
  if (state === 'loading' || !check) {
    return (
      <Card tone="light" className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex items-center gap-4"><ProcessingOrbit size={64} /><div className="min-w-0"><h2 className="type-label font-semibold text-ink">Checking your job match</h2><p role="status" className="mt-1 type-helper text-ink-soft">Comparing the role with your Career Profile. Your level options unlock when results arrive.</p></div></div>
        <p className="type-helper leading-relaxed text-ink-soft">This check reviews role fit, requirements and preparation options. Keep this page open.</p>
      </Card>
    )
  }
  const tone =
    check.before === null
      ? { box: 'border-line bg-canvas', title: 'text-ink-soft', label: 'ATS score pending clarification' }
      : check.fieldMatch === 'same'
      ? { box: 'border-teal/40 bg-teal-soft/50', title: 'text-teal', label: 'Strong match — this job is in your field' }
      : check.fieldMatch === 'related'
        ? { box: 'border-gold-line bg-gold-bg', title: 'text-gold-text', label: 'Partly your field' }
        : { box: 'border-alert/30 bg-alert-soft', title: 'text-alert', label: 'Outside your field' }
  return (
    <Card tone="light" className={cn('flex flex-col gap-2.5 border-2 p-5', tone.box)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className={cn('type-label font-semibold', tone.title)}>{tone.label}</p>
        <p className="type-helper text-ink-muted">
          Your resume today: <strong className="font-mono text-ink">{check.before === null ? 'Pending clarification' : check.before}</strong>
        </p>
      </div>
      <p className="type-helper leading-relaxed text-ink-soft">
        {check.before === null ? `Insufficient date precision. Your ${check.candidateField} experience and this ${check.jobField} role can still be reviewed; other assessable results remain available.` : check.fieldMatch === 'same'
          ? `Your experience (${check.candidateField}) matches this ${check.jobField} role.`
          : check.fieldMatch === 'related'
            ? `Your experience (${check.candidateField}) shares part of the work of this ${check.jobField} role. Requirements outside your field stay unmet, so the score has a ceiling.`
            : `This job is ${check.jobField}; your experience is ${check.candidateField}. Even after optimization your resume will score low for it (up to ${check.expected.high}) — jobs in your own field will score much higher. You can still go ahead.`}
      </p>
      {check.beforeScore?.v2 ? <p className="type-helper text-ink-muted">Level estimates show potential based on your recorded experience. The final comparison scores the actual before and after documents. Grammar and Word export checks may still be incomplete.</p> : null}
      {check.beforeScore?.v2 ? <details className="rounded-ctl border border-line bg-white p-3"><summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">Initial screening and score breakdown</summary><div className="mt-3 flex flex-col gap-4"><PartBars score={check.beforeScore} /><JobScoreDetails score={check.beforeScore} /></div></details> : null}
      {!check.typical && check.jobEvidence?.length ? <JobEvidenceMap rows={check.jobEvidence.filter(row => !selectableTerms.has(row.term))} /> : null}
      {/* No advert (2026-10-02): matched against the typical Gulf advert for the
          title — shown, so the user sees exactly what the score is based on. */}
      {check.typical ? (
        <div className="flex flex-col gap-2 rounded-ctl border border-gold/40 bg-gold-soft/60 p-3">
          <p className="type-helper font-semibold text-ink">No job advert pasted — matched against typical {title} requirements in the Gulf</p>
          <p className="type-helper leading-snug text-ink-soft">
            Your resume is written for what most Gulf adverts for this title ask. A real advert uses its own words, and the ATS
            looks for those exact words — so if you have the advert (even a WhatsApp message), paste it for a much stronger match.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={onPasteAdvert} className={buttonVariants({ variant: 'primary', size: 'sm' })}>
              Paste the real advert
            </button>
            {check.typicalAdvert ? (
              <button type="button" onClick={() => setShowAdvert((v) => !v)} className="min-h-11 type-helper font-semibold text-teal underline-offset-2 hover:underline">
                {showAdvert ? 'Hide typical requirements' : 'See the typical requirements'}
              </button>
            ) : null}
          </div>
          {showAdvert && check.typicalAdvert ? (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-ctl border border-line bg-white p-3 font-sans type-helper leading-relaxed text-ink-soft">{check.typicalAdvert}</pre>
          ) : null}
        </div>
      ) : null}
      {check.askCertifications.length ? (
        <div className="flex flex-col gap-2 rounded-ctl border border-line bg-white p-3">
          <p className="type-helper font-semibold text-ink">This job asks for certificates your profile does not show</p>
          <p className="type-helper leading-snug text-ink-muted">These are screening requirements to verify before applying. They are not added automatically. A higher keyword score does not resolve a missing qualification or licence.</p>
          <ul className="flex flex-col divide-y divide-line">
            {check.askCertifications.map(cert => <li key={cert.term} className="flex flex-wrap items-center justify-between gap-2 py-2 type-helper"><span className="text-ink">{cert.term}{cert.importance === 'must' ? <span className="ml-1.5 type-caption font-semibold text-alert">required</span> : null}</span></li>)}
          </ul>
          <p className="type-helper text-ink-muted">You can inspect your qualifications in the final resume review. Keep any unmet mandatory requirement visible.</p>
        </div>
      ) : null}
    </Card>
  )
}

function PartToggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onToggle}
      className={cn(
        'flex min-h-11 items-center gap-3 rounded-card border bg-white px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal',
        on ? 'border-teal' : 'border-line',
      )}
    >
      <span
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-[6px] type-caption text-white',
          on ? 'bg-teal' : 'border-[1.5px] border-line-strong',
        )}
      >
        {on ? '✓' : ''}
      </span>
      <span className="type-helper font-semibold text-ink">{label}</span>
    </button>
  )
}

export default function OptimizeSetupPage() {
  return (
    <Suspense>
      <SetupScreen />
    </Suspense>
  )
}
