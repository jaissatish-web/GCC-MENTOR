'use client'
import { PageSkeleton } from '@/components/ui/Skeleton'

import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Layers3, Pencil, Target } from 'lucide-react'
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
import { JobFitComplete, JobFitProcessing, PersonalJobFit } from '@/components/optimizer/PersonalJobFit'
import { buildJobFitReview, estimateTailoringCoverage } from '@/lib/optimizer/jobFitReview'
import { JobScoreDetails } from '@/components/optimizer/JobScoreDetails'
import { EvidenceSuggestion } from '@/components/optimizer/EvidenceSuggestion'
import { GapDecisionPlan, getPriorityGapDecisions } from '@/components/optimizer/GapDecisionPlan'
import type { JobEvidenceRow } from '@/lib/optimizer/v3/jobEvidenceMap'
import { TailoringReview, type ReviewState } from '@/components/optimizer/TailoringReview'
import type { TailoringReviewSelection, TailoringSuggestion } from '@/lib/optimizer/tailoringReview'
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
    depth: 'Light polish',
    fit: 'Keep your wording close to the original.',
    changes: ['Polish your summary and work bullets.', 'Use only facts saved in your profile.'],
    icon: Pencil,
    surface: 'border-green-200 hover:border-green-600 peer-checked:border-green-800 peer-checked:ring-green-800',
    header: 'bg-green-50 text-green-950',
    accent: 'bg-teal-100 text-teal-900',
    ink: 'text-teal-800',
  },
  {
    value: 'moderate',
    label: 'Moderate',
    depth: 'Job-focused',
    fit: 'Bring your most relevant experience forward.',
    changes: ['Bring the most relevant work to the front.', 'Review suggested duties and skills before adding them.'],
    icon: Target,
    surface: 'border-green-200 hover:border-green-600 peer-checked:border-green-800 peer-checked:ring-green-800',
    header: 'bg-green-200 text-green-950',
    accent: 'bg-green-100 text-green-950',
    ink: 'text-green-800',
  },
  {
    value: 'high',
    label: 'Hard',
    depth: 'Deep tailoring',
    fit: 'Reframe real experience for a different role.',
    changes: ['Tailor selected sections more closely to the job.', 'Show how your existing skills carry over.'],
    icon: Layers3,
    surface: 'border-green-200 hover:border-green-600 peer-checked:border-green-800 peer-checked:ring-green-800',
    header: 'bg-green-900 text-white',
    accent: 'bg-green-100 text-green-950',
    ink: 'text-green-800',
  },
] as const

interface JobCheck {
  tailoringSuggestions?: TailoringSuggestion[]
  titleGuidance?: { sources: Array<{ title: string; url: string }>; evidence?: JobEvidenceRow[] }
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
  const [reviewByLevel, setReviewByLevel] = useState<Partial<Record<OptimizationLevel, Record<string, ReviewState>>>>({})
  const [confirmedSkills, setConfirmedSkills] = useState<string[]>([])
  const [confirmedRequirements, setConfirmedRequirements] = useState<string[]>([])
  const [expOn, setExpOn] = useState<Record<string, boolean>>({})
  const [level, setLevel] = useState<OptimizationLevel>('moderate')
  const [levelSelected, setLevelSelected] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [staleReview, setStaleReview] = useState(false)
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
        if (typeof data?.id !== 'string' || !data.id) throw new Error('Missing Career Profile')
        setProfileId(data.id)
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
        const result = data.check as JobCheck
        setCheck(result)
        setReviewByLevel({})
        setLevel(result.typical || result.mode === 'target_title_only' ? 'easy' : 'moderate')
        setLevelSelected(true)
        setConfirmedSkills([])
        setConfirmedRequirements([])
        setNotesConfirmed(false)
        setFirstTime(!!data.firstTime)
        setConsented(!!data.consented)
        setCheckState('done')
      })
      .catch(() => {
        setCheckState('error')
      })
  }, [draft, profileId, checkRun])

  const selectedIds = useMemo(() => experiences.filter((e) => expOn[e.id]).map((e) => e.id), [experiences, expOn])
  const allSelected = summaryOn && skillsOn && selectedIds.length === experiences.length
  const availableSuggestions = (check?.typical || check?.mode === 'target_title_only' ? [] : check?.dutySuggestions ?? []).filter((item) => item.levels.includes(level) && (item.block === 'summary' ? summaryOn : selectedIds.includes(item.block)))
  const resumeSkills = check?.typical || check?.mode === 'target_title_only' ? [] : check?.resumeSkills
  const evidenceFor = (term: string) => check?.typical ? undefined : check?.jobEvidence?.find(row => row.term === term && row.status === 'ask')
  const prioritize = <T extends {term: string},>(items: T[]) => [...items].sort((a, b) => Number(!!evidenceFor(b.term)?.question) - Number(!!evidenceFor(a.term)?.question))
  const interactive = Array.isArray(check?.tailoringSuggestions)
  const reviewState = useMemo(() => reviewByLevel[level] ?? {}, [reviewByLevel, level])
  const typical = check?.typical || check?.mode === 'target_title_only'
  const eligibleRows = useMemo(() => (check?.tailoringSuggestions ?? []).filter(row =>
    (!row.requiresConfirmation || !typical && row.level !== 'easy')
    && (row.section === 'summary' ? summaryOn : row.section === 'skills' ? skillsOn : !!row.roleId && selectedIds.includes(row.roleId))), [check, typical, summaryOn, skillsOn, selectedIds])
  const reviewRows = eligibleRows.filter(row => row.level === level)
  const coverageGroups = useMemo(() => check && !typical ? buildJobFitReview(check.jobEvidence ?? [], check.beforeScore?.v2?.screening).groups : [], [check, typical])
  const activeCoverage = estimateTailoringCoverage(coverageGroups, reviewRows)
  const eligibleAdditions = activeCoverage?.added ?? 0
  const tailoringReview = useMemo<TailoringReviewSelection[]>(() => reviewRows.flatMap(row => {
    const choice = reviewState[row.id]
    if (!choice?.checked) return []
    const edited = row.action !== 'remove' ? choice.editedText?.trim() : undefined
    return [{ id: row.id, ...(edited && edited !== row.text ? { editedText: edited } : {}), ...(row.requiresConfirmation ? { confirmedNewFact: true } : {}) }]
  }), [reviewRows, reviewState])
  const decisionOptions = !interactive && levelSelected && level !== 'easy' && !check?.typical && check?.mode !== 'target_title_only' ? [
    ...prioritize(availableSuggestions).map(item => ({
      id: item.id, term: item.term, kind: 'duty' as const, importance: item.importance,
      roleLabel: experiences.find(entry => entry.id === item.block)?.label,
      sourceQuote: item.quote, checked: confirmedRequirements.includes(item.id),
      onChange: (checked: boolean) => setConfirmedRequirements(prev => checked ? [...new Set([...prev, item.id])] : prev.filter(id => id !== item.id)),
    })),
    ...prioritize(resumeSkills ?? []).map(item => ({
      id: item.id, term: item.term, kind: 'skill' as const, importance: item.importance,
      checked: confirmedSkills.includes(item.id),
      onChange: (checked: boolean) => setConfirmedSkills(prev => checked ? [...new Set([...prev, item.id])] : prev.filter(id => id !== item.id)),
    })),
  ] : []
  const screening = check?.beforeScore?.v2?.screening ?? []
  const evidence = check?.jobEvidence ?? []
  const termKey = (term: string) => term.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!:;,]+$/g, '').trim()
  const readOnly = new Set([
    ...screening.map(item => termKey(item.term)),
    ...evidence.filter(item => item.employerReview || item.scopeReview || item.workStatusReview || item.status === 'supported').map(item => termKey(item.term)),
  ])
  const reviewableOptions = decisionOptions.filter(item => !readOnly.has(termKey(item.term)))
  const gapPlan = { screening, evidence, options: reviewableOptions }
  const priorityDecisions = getPriorityGapDecisions(gapPlan)
  const topGapCount = priorityDecisions.length
  const topOptions = new Set(priorityDecisions.flatMap(row => row.option ? [row.option.id] : []))
  const otherOptions = reviewableOptions.filter(item => !topOptions.has(item.id))
  const selectedSkills = reviewableOptions.filter(item => item.kind === 'skill' && item.checked).map(item => item.id)
  const selectedRequirements = reviewableOptions.filter(item => item.kind === 'duty' && item.checked).map(item => item.id)
  const noReviewedChanges = interactive && !tailoringReview.length && !(applicationNotes.trim() && notesConfirmed)
  const nothingSelected = !summaryOn && !skillsOn && selectedIds.length === 0 && selectedSkills.length === 0
  const hasJobDescription = !!draft && draft.job_description.trim() !== ''

  // Named steps for the build screen, from what is selected.
  const buildSteps = useMemo(() => {
    if (!draft) return []
    const list: string[] = [
      hasJobDescription ? 'Reading the job description' : `Working out what ${draft.target_job_title} roles ask for`,
      'Finding your strongest recorded experience',
    ]
    if (interactive) return [...list, 'Applying the changes you selected', 'Preparing your review and change summary']
    if (summaryOn) list.push('Rewriting your summary')
    for (const e of experiences) if (expOn[e.id]) list.push(e.hasDuties ? `Rewriting your activities at ${e.company || 'this role'}` : `Checking what fits this job at ${e.company || 'this role'}`)
    if (skillsOn) list.push('Ordering skills by relevance')
    list.push('Checking recorded facts and your confirmations for this resume')
    list.push('Preparing your review and change summary')
    return Array.from(new Set(list))
  }, [draft, hasJobDescription, summaryOn, skillsOn, experiences, expOn, interactive])

  // Moderate and High add points: the first time, the user agrees once.
  const checkReady = checkState === 'done' && check !== null
  const needsAgreement = levelSelected && level !== 'easy' && !consented
  const onSubmit = useCallback(async () => {
    if (!draft || !profileId || !checkReady || !levelSelected || submitting || nothingSelected || noReviewedChanges || needsNotesConfirmation || (needsAgreement && !agreed)) return
    setError(null)
    setStaleReview(false)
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
          selectedBlocks: { summary: summaryOn, experienceIds: selectedIds, skills: skillsOn, confirmedRequirements: selectedRequirements, confirmedSkills: selectedSkills, ...(interactive ? { tailoringReview } : {}), ...(applicationNotes.trim() ? { applicationNotes: applicationNotes.trim() } : {}) },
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
          if (interactive && res.status === 409 && responseBody?.code === 'TAILORING_REVIEW') setStaleReview(true)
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
        // Interactive review creates a separate résumé and never deletes the previous result.
        const replaceId = window.sessionStorage.getItem(OPTIMIZATION_REPLACE_PACKAGE_KEY)
        window.sessionStorage.removeItem(OPTIMIZATION_REPLACE_PACKAGE_KEY)
        if (replaceId && !interactive) {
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
  }, [draft, profileId, checkReady, levelSelected, submitting, nothingSelected, hasJobDescription, summaryOn, skillsOn, selectedIds, selectedRequirements, selectedSkills, level, router, buildSteps, needsAgreement, agreed, applicationNotes, notesConfirmed, needsNotesConfirmation, interactive, tailoringReview, noReviewedChanges])

  if (!draft) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <PageSkeleton label="Loading your profile" />
      </main>
    )
  }

  if (checkState === 'loading' || (checkState === 'idle' && !loadError)) {
    return (
      <main className="flex min-h-dvh flex-col font-redesign-sans">
        <div className="ui-page ui-page-form page-gutter mx-auto flex w-full flex-1 flex-col gap-4 pb-10">
          <FlowHeader step={2} onBack={() => router.push('/optimize/target')} backLabel="Back to Job Details"
            title="Review your job fit" subtitle="Based on the job and your saved Career Profile." />
          <JobFitProcessing title={draft.target_job_title} hasAdvert={hasJobDescription} profileReady={!!profileId} />
        </div>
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
    <main data-workspace-light data-optimizer-review className="flex min-h-dvh flex-col bg-[#f7f4ed] font-redesign-sans text-[#182744]">
      <div className="ui-page ui-page-form page-gutter mx-auto flex w-full flex-1 flex-col gap-3 pb-10 pt-3">
        <header className="border-b border-[#ded9ce] pb-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <button type="button" onClick={() => router.push('/optimize/target')} className="inline-flex min-h-11 items-center gap-2 rounded-md type-helper font-semibold text-[#182744] focus-visible:outline-2 focus-visible:outline-blue-800">
              <ArrowLeft className="size-4" aria-hidden="true" /> Job details
            </button>
            {checkReady ? <JobFitComplete /> : null}
          </div>
          <p className="mt-2 type-helper text-slate-600">Résumé optimizer · Review and confirm</p>
          <h1 className="mt-1 break-words text-[26px] font-semibold leading-tight tracking-tight text-[#182744] sm:text-[32px]">{draft.target_job_title}</h1>
          {hasJobDescription ? <button type="button" aria-expanded={showDescription} onClick={() => setShowDescription(v => !v)} className="min-h-11 rounded-sm type-helper font-semibold text-[#182744] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-800">
            {showDescription ? 'Hide job description' : 'Show job description'}
          </button> : <p className="mt-1 type-helper text-slate-600">Title-only guidance · No job description provided</p>}
          {showDescription && hasJobDescription ? <div className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-ctl border border-[#ded9ce] bg-white p-3 type-helper text-[#182744]">{draft.job_description}</div> : null}
        </header>

        {loadError ? <Alert variant="danger">{loadError}</Alert> : null}

        {/* 1b. Job check — field match, honest scores, certificates to ask about */}
        <JobCheckCard state={checkState} check={check} title={draft.target_job_title} showScores={!interactive} onPasteAdvert={() => router.push('/optimize/target')}
          decisions={!interactive && check && !check.typical && check.mode !== 'target_title_only' ? <GapDecisionPlan {...gapPlan} /> : null} />

        {otherOptions.length ? <details className="rounded-card border border-line bg-white px-4 py-2 text-ink">
          <summary className="min-h-11 cursor-pointer py-2 type-label font-semibold">Review more suggestions ({otherOptions.length})</summary>
          <div className="grid gap-2 pb-3">
            {otherOptions.map(item => <EvidenceSuggestion key={item.id} {...item} evidence={evidenceFor(item.term)} />)}
          </div>
        </details> : null}

        {checkState === 'error' ? (
          <Alert variant="danger">
            <p>ATS compatibility checking could not finish. Retry the check before choosing your optimization level.</p>
            <Button variant="secondary" className="mt-3" onClick={() => { setCheckState('loading'); setCheckRun((n) => n + 1) }}>
              Retry ATS check
            </Button>
          </Alert>
        ) : null}

        {/* 2. The level */}
        <section data-workspace-light className={interactive ? "min-w-0 text-[#182744]" : "rounded-card border border-line bg-white p-4 text-ink"}>
          <fieldset disabled={!checkReady || submitting} aria-describedby="optimization-status" className="flex min-w-0 flex-col gap-3">
            <legend className="mb-2 type-label font-semibold text-[#182744]">{interactive ? 'Choose how much to tailor' : NAMES.level}</legend>
            {!interactive ? <p className="type-helper text-ink-soft">Choose how much to change.</p> : null}
            <div role="radiogroup" aria-label={NAMES.level} className={interactive ? "grid grid-cols-3 gap-1.5 sm:gap-3" : "grid gap-3 lg:grid-cols-3"}>
              {LEVELS.map((option, index) => {
                const selected = levelSelected && level === option.value
                const recommended = checkReady && (check?.typical || check?.mode === 'target_title_only' ? option.value === 'easy' : option.value === 'moderate')
                const Icon = option.icon
                const id = `optimization-level-${option.value}`
                const rows = eligibleRows.filter(item => item.level === option.value)

                return (
                  <div key={option.value} className="relative flex min-w-0">
                    <input
                      id={id}
                      type="radio"
                      name="optimization-level"
                      className="peer sr-only"
                      value={option.value}
                      aria-labelledby={`${id}-title${recommended ? ` ${id}-recommended` : ''}`}
                      aria-describedby={`${id}-description`}
                      checked={selected}
                      onChange={() => {
                        if (!interactive && option.value !== level) {
                          setConfirmedSkills([])
                          setConfirmedRequirements([])
                          setNotesConfirmed(false)
                        }
                        setLevel(option.value)
                        setLevelSelected(true)
                      }}
                    />
                    {interactive ? (
                      <label htmlFor={id} data-tailoring-level className={cn('flex min-w-0 w-full cursor-pointer flex-col gap-1 rounded-xl border px-2 py-2.5 sm:px-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-800', selected ? 'border-[#182744] bg-[#182744] text-white' : 'border-[#d9d3c7] bg-[#fffdf8] text-[#182744] hover:border-[#182744]')}>
                        <span aria-hidden="true" className="flex h-3 items-end gap-0.5">
                          {[5, 8, 12].map((height, i) => <span key={height} style={{height}} className={cn('w-1 rounded-[2px]', i <= index ? selected ? 'bg-[#efba66]' : 'bg-[#536683]' : selected ? 'bg-[#9ba6b7]' : 'bg-[#c7c9ce]')} />)}
                        </span>
                        <span id={`${id}-title`} className="break-words text-[13px] font-semibold sm:text-base">{option.label}</span>
                        <span id={`${id}-description`} className={cn('break-words text-[11px] leading-tight sm:text-sm', selected ? 'text-slate-100' : 'text-slate-700')}>
                          {option.depth}<span className="sr-only">. {option.fit}</span>
                        </span>
                        {recommended ? <span id={`${id}-recommended`} className="sr-only">Recommended</span> : null}
                        <span className={cn('mt-0.5 text-[10px] leading-tight sm:text-xs', selected ? 'text-[#f7d9a9]' : 'text-slate-600')}>{rows.length} {rows.length === 1 ? 'suggestion' : 'suggestions'}</span>
                      </label>
                    ) : (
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
                        <span id={`${id}-title`} className="text-base font-semibold leading-tight">{option.label}</span>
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
                    </label>
                    )}
                  </div>
                )
              })}
            </div>
            {/* Parts to rewrite — all by default, adjustable. */}
            <details className="group rounded-ctl border border-[#ded9ce] bg-[#fffdf8] px-3 py-2">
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
                    onToggle={() => {
                      if (expOn[e.id]) {
                        const scoped = new Set((check?.dutySuggestions ?? []).filter(item => item.block === e.id).map(item => item.id))
                        setConfirmedRequirements(prev => prev.filter(id => !scoped.has(id)))
                      }
                      setExpOn(prev => ({ ...prev, [e.id]: !prev[e.id] }))
                    }}
                  />
                ))}
                <PartToggle label="Skills — order existing skills by relevance" on={skillsOn} onToggle={() => setSkillsOn((v) => !v)} />
                <p className="type-helper text-ink-muted">Deselected parts keep their original content. Existing skills can be reordered; we add only the skills and duties you confirm.</p>
              </div>
            </details>
          </fieldset>
        </section>

        {interactive && checkReady ? <TailoringReview
          rows={reviewRows}
          choices={reviewState}
          setChoices={change => setReviewByLevel(prev => ({ ...prev, [level]: change(prev[level] ?? {}) }))}
        /> : null}

        {interactive && checkReady && !typical && topGapCount ? <details className="rounded-xl border border-[#ded9ce] bg-[#fffdf8] px-3">
          <summary className="min-h-11 cursor-pointer py-2.5 type-helper font-semibold text-[#182744]">See more items to check</summary>
          <div className="pb-3"><GapDecisionPlan {...gapPlan} /></div>
        </details> : null}

        {interactive && checkReady && (activeCoverage || (!typical && check?.beforeScore?.v2)) ? <details className="rounded-xl border border-[#ded9ce] bg-[#fffdf8] px-3">
          <summary className="min-h-11 cursor-pointer py-2.5 type-helper font-semibold text-[#182744]">View match details</summary>
          {activeCoverage ? <section data-tailoring-impact data-workspace-light
          aria-labelledby="tailoring-impact-heading" className="mb-3 rounded-lg bg-[#f2ecdf] p-3 text-[#182744]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="tailoring-impact-heading" className="type-label font-semibold">{LEVELS.find(option => option.value === level)?.label} · Coverage preview</h2>
            {eligibleAdditions ? <span className="rounded-full bg-[#d0eadf] px-2.5 py-1 text-xs font-semibold text-[#17483c]">+{activeCoverage.afterPercent - activeCoverage.beforePercent} percentage points possible</span> : null}
          </div>
          <div aria-live="polite" className="mt-3 grid grid-cols-2 gap-2 sm:gap-4">
            {([['In your profile', activeCoverage.beforePercent, activeCoverage.baseline], ['If you confirm and add', activeCoverage.afterPercent, activeCoverage.baseline + activeCoverage.added]] as const).map(([label, percent, count], index) =>
              <div key={label} className="min-w-0 rounded-lg bg-white p-2.5">
                <p className="type-helper font-medium">{label}</p>
                <p className="mt-1 text-[25px] font-semibold leading-tight tabular-nums">{percent}% <span className="type-caption font-normal">· {count}/{activeCoverage.total}</span></p>
                <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#dce9ee]">
                  <div className={'h-full rounded-full ' + (index ? 'bg-[#157466]' : 'bg-[#5486a0]')} style={{width: `${percent}%`}} />
                </div>
              </div>
            )}
          </div>
          <p className="mt-2.5 type-helper">{eligibleAdditions
            ? 'Only if the suggested additions are true and you choose to include them. This is not a hiring prediction.'
            : 'The suggestions below can improve how your experience reads. They do not add evidence for more requirements.'}</p>
          </section> : null}
          {!typical && check?.beforeScore?.v2 ? <div className="grid gap-4 pb-3"><p className="type-helper text-slate-700">Starting résumé estimate: <strong>{check.before ?? 'Needs more precise dates'}</strong>. This is not the employer’s ATS score.</p><PartBars score={check.beforeScore} /><JobScoreDetails score={check.beforeScore} /></div> : null}
        </details> : null}

        {levelSelected ? (
          <Card tone="light" className="flex flex-col gap-3 !border-[#ded9ce] !bg-[#fffdf8] p-4 sm:p-5">
            <div>
              <label htmlFor="application-notes" className="type-label font-semibold text-ink">Anything else we should follow?</label>
              <span className="ml-2 type-helper text-ink-muted">Optional</span>
              <p id="application-notes-help" className="mt-1 type-helper text-ink-soft">One instruction per line. Name the role or project. Changes apply to this résumé only.</p>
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

        {error ? <Alert variant="danger">
          <p>{error}</p>
          {staleReview ? <Button variant="secondary" className="mt-3" onClick={() => {
            setError(null)
            setStaleReview(false)
            setCheckState('loading')
            setCheckRun(n => n + 1)
          }}>Review job fit again</Button> : null}
        </Alert> : null}
        {nothingSelected ? (
          <p className="text-center type-helper text-ink-muted">Select the summary, skills ordering or at least one role to optimise.</p>
        ) : null}

        {interactive && checkReady ? <section data-confirmation-review aria-labelledby="confirmation-review-title" className="rounded-xl border border-[#ded9ce] bg-[#fffdf8] p-4 text-[#182744]">
          <h2 id="confirmation-review-title" className="type-label font-semibold">Confirm what goes into this résumé</h2>
          <p className="mt-1 type-helper text-slate-700">Only the changes you choose are applied to this job’s copy. Your Career Profile stays as it is.</p>
          {tailoringReview.length ? <details open className="mt-2 border-t border-[#ded9ce]">
            <summary className="min-h-11 cursor-pointer py-2.5 type-helper font-semibold">{tailoringReview.length} {tailoringReview.length === 1 ? 'change' : 'changes'} selected</summary>
            <ul className="grid gap-2 pb-1">
              {reviewRows.flatMap(row => {
                const selected = tailoringReview.find(choice => choice.id === row.id)
                return selected ? <li key={row.id} className="min-w-0 rounded-md bg-[#f4efe6] p-2 type-helper">
                  <p className="break-words font-semibold">{row.action === 'add' ? 'Add' : row.action === 'remove' ? 'Remove' : row.action === 'prioritize' ? 'Move up' : 'Polish'} · {row.destination}</p>
                  <p className="break-words">{selected.editedText ?? row.text}</p>
                </li> : []
              })}
            </ul>
          </details> : <p className="mt-2 type-helper font-medium">No suggested changes selected yet.</p>}
          {applicationNotes.trim() ? <details className="mt-2 border-t border-[#ded9ce]">
            <summary className="min-h-11 cursor-pointer py-2.5 type-helper font-semibold">{notesConfirmed ? 'Confirmed instructions' : 'Instructions need your confirmation'}</summary>
            <p className="whitespace-pre-wrap break-words type-helper">{applicationNotes.trim()}</p>
          </details> : null}
        </section> : null}

        <div className="mt-1 grid gap-2 rounded-card border border-[#ded9ce] bg-[#fffdf8] p-3" data-workspace-light>
        <p id="optimization-status" role="status" className="text-center type-helper text-ink-soft">
          {!checkReady
            ? checkState === 'error' ? 'Retry ATS checking to continue.' : 'Checking your profile against this target.'
            : !levelSelected ? 'Review the job fit and choose a tailoring approach.'
            : noReviewedChanges ? 'Select a suggested change or confirm an instruction to build your résumé.'
            : needsNotesConfirmation ? 'Confirm your instructions above to continue.'
            : interactive ? 'Build a separate copy for this job.'  : `${selectedSkills.length + selectedRequirements.length} additions selected. Anything unchecked stays out of your draft.`}
        </p>
        <Button
          variant="purchase"
          className="w-full !bg-[#182744] !text-white hover:!bg-[#293d5e]"
          disabled={staleReview || !checkReady || !levelSelected || submitting || !profileId || nothingSelected || noReviewedChanges || needsNotesConfirmation || (needsAgreement && !agreed)}
          onClick={onSubmit}
        >
          {interactive ? 'Confirm and build résumé' : CTA.optimizeCv}
        </Button>
        </div>
      </div>
    </main>
  )
}

// Display the actual check result. Recommendations still use their unchanged IDs.
function JobCheckCard({ state, check, title, showScores, onPasteAdvert, decisions }: { showScores: boolean; decisions: React.ReactNode; state: 'idle' | 'loading' | 'done' | 'error'; check: JobCheck | null; title: string; onPasteAdvert: () => void }) {
  const [showAdvert, setShowAdvert] = useState(false)
  if (state !== 'done' || !check) return null
  const sources = (check.titleGuidance?.sources ?? []).filter(source => {
    try { return new URL(source.url).protocol === 'https:' } catch { return false }
  })
  return (
    <Card tone="light" data-workspace-light className="flex min-w-0 flex-col gap-3 !border-[#ded9ce] !bg-[#fffdf8] p-3 sm:p-5">
      {!check.typical && check.mode !== 'target_title_only' ? <PersonalJobFit screening={check.beforeScore?.v2?.screening} evidence={check.jobEvidence} /> : null}
      {!check.typical && check.mode === 'job_description' && check.fieldMatch === 'different' ?
        <p className="type-helper text-ink-soft">This role is in a different field. Focus on experience that carries over, and check the required qualifications.</p> : null}
      {decisions}
      {showScores && !check.typical && check.mode !== 'target_title_only' && check.beforeScore?.v2 ? <details className="rounded-ctl border border-line bg-white p-3" data-workspace-light><summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">View score details</summary><div className="mt-3 flex flex-col gap-4"><p className="type-helper text-ink-soft">Starting résumé estimate: <strong>{check.before ?? 'Needs more precise dates'}</strong>. This is not the employer’s ATS score.</p><PartBars score={check.beforeScore} /><JobScoreDetails score={check.beforeScore} /></div></details> : null}
      {/* No advert (2026-10-02): matched against the typical Gulf advert for the
          title — shown, so the user sees exactly what the score is based on. */}
      {(check.typical || check.mode === 'target_title_only') ? (
        <div className="flex flex-col gap-2 rounded-ctl border border-gold/40 bg-gold-soft/60 p-3">
          <p className="type-helper font-semibold text-ink">General résumé guidance for {title}</p>
          <p className="type-helper leading-snug text-ink-soft">
            {sources.length ? 'Based on public examples of similar roles. Not matched to an employer.' : 'General guidance from the title only. Not matched to an employer.'} We’ll tailor your recorded experience; paste the advert to check specific gaps.
          </p>
          {sources.length && check.titleGuidance?.evidence?.length ? <PersonalJobFit typical evidence={check.titleGuidance.evidence} /> : null}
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
          {sources.length ? <details>
            <summary className="min-h-10 cursor-pointer type-helper font-semibold text-green-900">See public sources</summary>
            <ul className="grid gap-2 pb-2 pl-4 type-helper">
              {sources.map(source => <li key={source.url} className="list-disc"><a href={source.url} target="_blank" rel="noopener noreferrer" className="break-words text-green-900 underline">{source.title}</a></li>)}
            </ul>
          </details> : null}
          {showAdvert && check.typicalAdvert ? (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-ctl border border-line bg-white p-3 font-sans type-helper leading-relaxed text-ink-soft">{check.typicalAdvert}</pre>
          ) : null}
        </div>
      ) : null}
      {!check.beforeScore?.v2 && check.askCertifications.length ? (
        <div className="flex flex-col gap-2 rounded-ctl border border-line bg-white p-3">
          <p className="type-helper font-semibold text-ink">This job asks for certificates your profile does not show</p>
          <p className="type-helper leading-snug text-ink-muted">Check these before applying. None are added automatically.</p>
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
